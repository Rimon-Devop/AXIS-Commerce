import express, { type Request, type Response, type Router } from 'express';
import { z } from 'zod';
import { workspaceParams, type Permission } from '@axis/contracts';
import type { WorkspaceScope } from '../db/scope';
import type { ActiveSession, AuthService } from '../services/auth';
import { forbidden, HttpError, notFound, unauthenticated } from './errors';

export type Method = 'get' | 'post' | 'patch';
export type Access = 'public' | 'session' | Permission;

interface Spec<Q extends z.ZodType, B extends z.ZodType, R extends z.ZodType> {
  summary: string;
  query?: Q;
  body?: B;
  /** Applied on the way out, so fields outside the contract never leave the server. */
  response?: R;
  /** The route reads the bytes of the request itself. */
  upload?: 'text/csv' | 'application/json';
  /** Sends the result as a file to download. */
  file?: true;
}
export const csvFileSchema = z.object({ name: z.string(), body: z.string() });

/** What a workspace route receives. */
interface WorkspaceContext {
  scope: WorkspaceScope;
  /** The `:id` in the path. Empty for routes without one. */
  id: string;
  /** Sent with every write, so a repeated request does its work once. */
  key: string;
}
export interface RouteInfo extends Spec<z.ZodType, z.ZodType, z.ZodType> {
  method: Method;
  path: string;
  access: Access;
}

type Input<Q extends z.ZodType, B extends z.ZodType, C> = C & {
  query: z.output<Q>;
  body: z.output<B>;
  req: Request;
  res: Response;
};
type Handler<Q extends z.ZodType, B extends z.ZodType, R extends z.ZodType, C> = (
  input: Input<Q, B, C>,
) => Promise<z.input<R> | undefined>;

function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  throw new HttpError(
    400,
    'INVALID_REQUEST',
    'Some values are not valid.',
    result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
  );
}

function requireSession(req: Request): ActiveSession {
  if (!req.session) throw unauthenticated();
  return req.session;
}

export function requireKey(req: Request): string {
  const key = req.get('Idempotency-Key') ?? '';
  if (/^[\w-]{16,64}$/.test(key)) return key;
  throw new HttpError(
    400,
    'KEY_REQUIRED',
    'Send an Idempotency-Key header of 16 to 64 letters, numbers or hyphens.',
  );
}

/**
 * Every endpoint is declared here with its access rule. A workspace route
 * cannot be added without naming the permission it needs.
 */
export class Api {
  readonly router: Router = express.Router();
  readonly routes: RouteInfo[] = [];

  constructor(private readonly auth: AuthService) {}

  public<Q extends z.ZodType, B extends z.ZodType, R extends z.ZodType>(
    method: Method,
    path: string,
    spec: Spec<Q, B, R>,
    run: Handler<Q, B, R, object>,
  ): void {
    this.add({ method, path, access: 'public' }, spec, async () => ({}), run);
  }

  session<Q extends z.ZodType, B extends z.ZodType, R extends z.ZodType>(
    method: Method,
    path: string,
    spec: Spec<Q, B, R>,
    run: Handler<Q, B, R, { session: ActiveSession }>,
  ): void {
    const authorize = async (req: Request) => ({ session: requireSession(req) });
    this.add({ method, path, access: 'session' }, spec, authorize, run);
  }

  workspace<Q extends z.ZodType, B extends z.ZodType, R extends z.ZodType>(
    permission: Permission,
    method: Method,
    path: string,
    spec: Spec<Q, B, R>,
    run: Handler<Q, B, R, WorkspaceContext>,
  ): void {
    const authorize = async (req: Request) => {
      const session = requireSession(req);
      const { workspaceSlug } = parse(workspaceParams, {
        workspaceSlug: req.params.workspaceSlug,
      });
      const scope = await this.auth.scope(session, workspaceSlug, String(req.id));
      if (!scope.permissions.has(permission)) throw forbidden();
      const id = path.includes(':id') ? String(req.params.id) : '';
      if (id && !/^[0-9a-f]{24}$/.test(id)) throw notFound();
      return { scope, id, key: method === 'get' ? '' : requireKey(req) };
    };
    const full = `/workspaces/:workspaceSlug${path}`;
    this.add({ method, path: full, access: permission }, spec, authorize, run);
  }

  /** Authorizes first, then validates input, so strangers learn nothing from errors. */
  private add<Q extends z.ZodType, B extends z.ZodType, R extends z.ZodType, C extends object>(
    info: { method: Method; path: string; access: Access },
    spec: Spec<Q, B, R>,
    authorize: (req: Request) => Promise<C>,
    run: Handler<Q, B, R, C>,
  ): void {
    this.routes.push({ ...info, ...spec });
    // Express 5 forwards rejected promises to the error handler.
    this.router[info.method](info.path, async (req: Request, res: Response) => {
      const context = await authorize(req);
      const result = await run({
        ...context,
        query: (spec.query ? parse(spec.query, req.query) : undefined) as z.output<Q>,
        body: (spec.body ? parse(spec.body, req.body) : undefined) as z.output<B>,
        req,
        res,
      });
      if (spec.file) {
        const { name, body } = csvFileSchema.parse(result);
        res.attachment(name).type('text/csv').send(body);
      } else if (spec.response) res.json(spec.response.parse(result));
      else res.status(204).end();
    });
  }
}
