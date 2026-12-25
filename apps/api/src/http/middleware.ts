import { randomUUID } from 'node:crypto';
import { parseCookie, stringifySetCookie } from 'cookie';
import type { ErrorRequestHandler, Request, RequestHandler, Response } from 'express';
import type { ApiErrorBody } from '@axis/contracts';
import type { Config } from '../config';
import type { Logger } from '../logger';
import type { ActiveSession, AuthService } from '../services/auth';
import { HttpError, unauthenticated } from './errors';

declare global {
  // Express reads its request type from this namespace.
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      id: string;
      session: ActiveSession | null;
    }
  }
}

export function requestLog(logger: Logger): RequestHandler {
  return (req, res, next) => {
    req.id = randomUUID();
    req.session = null;
    res.setHeader('X-Request-Id', req.id);
    const started = performance.now();
    res.on('finish', () => {
      // The path only. Query strings can hold search terms.
      logger.info({
        requestId: req.id,
        method: req.method,
        path: req.originalUrl.split('?')[0],
        status: res.statusCode,
        ms: Math.round(performance.now() - started),
      });
    });
    next();
  };
}

// The __Host- prefix makes browsers require Secure, Path=/ and no Domain.
const cookieName = (config: Config) =>
  config.NODE_ENV === 'production' ? '__Host-axis_session' : 'axis_session';

export function setSessionCookie(res: Response, config: Config, session: ActiveSession | null) {
  res.append(
    'Set-Cookie',
    stringifySetCookie({
      name: cookieName(config),
      value: session?.token ?? '',
      httpOnly: true,
      secure: config.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      expires: session?.expiresAt ?? new Date(0),
    }),
  );
}

export function loadSession(auth: AuthService, config: Config): RequestHandler {
  return async (req, _res, next) => {
    req.session = await auth.resolve(parseCookie(req.headers.cookie ?? '')[cookieName(config)]);
    next();
  };
}

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);
/** Sign-in routes replace the session, so an old token must not block them. */
const NO_TOKEN = new Set(['/auth/login', '/demo/sessions']);

/** Open to strangers with an invitation. Somebody signed in still needs their token. */
const NO_SESSION = new Set(['/invites/lookup', '/invites/accept']);

/** The one route that takes a file. A page elsewhere cannot send this type unasked. */
const isUpload = (req: Request) =>
  /^\/workspaces\/[^/]+\/imports$/.test(req.path) && !!req.is('text/csv');

/** Writes need our own origin, JSON or an order file, and the session's token. */
export function protectWrites(auth: AuthService, config: Config): RequestHandler {
  return (req: Request, _res, next) => {
    if (SAFE.has(req.method)) return next();
    if (req.headers.origin !== config.APP_ORIGIN) {
      throw new HttpError(403, 'ORIGIN_REJECTED', 'This request came from another site.');
    }
    if (!req.is('application/json') && !isUpload(req)) {
      throw new HttpError(415, 'UNSUPPORTED_TYPE', 'Send JSON.');
    }
    if (NO_TOKEN.has(req.path)) return next();
    if (!req.session && NO_SESSION.has(req.path)) return next();
    if (!req.session) throw unauthenticated();
    if (!auth.csrfMatches(req.session.token, req.get('x-csrf-token'))) {
      throw new HttpError(403, 'CSRF_REJECTED', 'Reload the page and try again.');
    }
    next();
  };
}

const PARSER_ERRORS: Record<string, [number, string, string]> = {
  'entity.parse.failed': [400, 'INVALID_JSON', 'The request is not valid JSON.'],
  'entity.too.large': [413, 'TOO_LARGE', 'The request is too large.'],
  'encoding.unsupported': [415, 'UNSUPPORTED_TYPE', 'Send the request without compression.'],
  'request.aborted': [400, 'INCOMPLETE', 'The request was not complete.'],
  'request.size.invalid': [400, 'INCOMPLETE', 'The request was not complete.'],
};

export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (error: unknown, req, res, next) => {
    if (res.headersSent) return next(error);
    let known = error instanceof HttpError ? error : null;
    const parser = PARSER_ERRORS[(error as { type?: string } | null)?.type ?? ''];
    if (!known && parser) known = new HttpError(...parser);
    if (!known) logger.error({ requestId: req.id, err: error }, 'Unhandled error');
    const body: ApiErrorBody = {
      error: {
        code: known?.code ?? 'INTERNAL',
        message: known?.message ?? 'Something went wrong on our side. Try again.',
        requestId: req.id,
        fieldErrors: known?.fieldErrors ?? [],
      },
    };
    res.status(known?.status ?? 500).json(body);
  };
}
