import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import compression from 'compression';
import express, { type Express } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { MAX_IMPORT_BYTES } from '@axis/commerce-domain';
import type { Config } from './config';
import { ping } from './db/connect';
import { HttpError, notFound } from './http/errors';
import { errorHandler, loadSession, protectWrites, requestLog } from './http/middleware';
import { Api, type RouteInfo } from './http/router';
import { logger } from './logger';
import { registerRoutes } from './routes';
import { registerWebhookRoutes } from './routes/integrations';
import { AuthService } from './services/auth';

const MAX_WEBHOOK = '256kb';

export interface AppOptions {
  /** Built web app to serve from the same origin. */
  webRoot?: string;
  /** Sign-in attempts per address in 15 minutes. */
  signInLimit?: number;
  /** Demo copies opened per address in 15 minutes. */
  demoLimit?: number;
  /** Uses of an invitation link per address in 15 minutes. */
  inviteLimit?: number;
  /** Shop orders per address in 15 minutes. */
  checkoutLimit?: number;
  /** Report files per address in 15 minutes. */
  exportLimit?: number;
  /** Batches of shop events per address in 15 minutes. */
  eventLimit?: number;
  /** Webhooks per address in 1 minute. */
  webhookLimit?: number;
  /** Order files per address in 15 minutes. */
  importLimit?: number;
  requestLimit?: number;
}

export function createApp(
  config: Config,
  options: AppOptions = {},
): { app: Express; routes: RouteInfo[] } {
  const auth = new AuthService(config);
  const app = express();
  app.set('trust proxy', config.TRUST_PROXY_HOPS);
  app.set('query parser', 'simple');
  app.disable('x-powered-by');
  app.use(requestLog(logger));
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'self'"],
          baseUri: ["'none'"],
          fontSrc: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          imgSrc: ["'self'", 'data:'],
          objectSrc: ["'none'"],
        },
      },
      hsts: config.NODE_ENV === 'production',
    }),
  );

  const v1 = express.Router();
  v1.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  v1.get('/health', (_req, res) => void res.json({ status: 'ok' }));
  v1.get('/ready', async (_req, res) => {
    const ready = await ping();
    res.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'unavailable' });
  });
  // Counts live in this process. Several API processes would need a shared store.
  const limit = (max: number, minutes: number) =>
    rateLimit({
      windowMs: minutes * 60_000,
      limit: max,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: () => {
        throw new HttpError(429, 'RATE_LIMITED', 'Too many attempts. Wait a few minutes.');
      },
    });
  v1.use('/auth/login', limit(options.signInLimit ?? 20, 15));
  v1.use('/demo/sessions', limit(options.demoLimit ?? 10, 15));
  v1.use('/invites', limit(options.inviteLimit ?? 30, 15));
  v1.use('/account/password', limit(options.signInLimit ?? 20, 15));
  v1.use('/public/stores/:storeSlug/checkout', limit(options.checkoutLimit ?? 30, 15));
  v1.use('/public/stores/:storeSlug/events', limit(options.eventLimit ?? 300, 15));
  v1.post('/workspaces/:workspaceSlug/reports/exports', limit(options.exportLimit ?? 60, 15));
  v1.post('/workspaces/:workspaceSlug/imports', limit(options.importLimit ?? 30, 15));
  v1.use('/webhooks', limit(options.webhookLimit ?? 300, 1));
  v1.use(limit(options.requestLimit ?? 600, 1));

  // A signature covers the exact bytes, so webhooks are read before any parser.
  // They come from other servers and have no session, origin or token to check.
  const hooks = new Api(auth);
  registerWebhookRoutes(hooks, config);
  v1.use('/webhooks', express.raw({ type: () => true, limit: MAX_WEBHOOK, inflate: false }));
  v1.use(hooks.router);

  v1.post(
    '/workspaces/:workspaceSlug/imports',
    express.raw({ type: 'text/csv', limit: MAX_IMPORT_BYTES, inflate: false }),
  );
  v1.use(express.json({ limit: '32kb' }));
  v1.use(loadSession(auth, config));
  v1.use(protectWrites(auth, config));

  const api = new Api(auth);
  registerRoutes(api, auth, config);
  v1.use(api.router);
  v1.use(() => {
    throw notFound();
  });
  app.use('/api/v1', v1);

  if (options.webRoot && existsSync(path.join(options.webRoot, 'index.html'))) {
    const root = path.resolve(options.webRoot);
    // Pages and code only. Answers of the API hold secrets, and packing those can reveal them.
    app.use(compression());
    app.use(
      '/assets',
      express.static(path.join(root, 'assets'), { immutable: true, maxAge: '1y' }),
    );
    app.use(express.static(root, { index: false }));
    // A shared link needs the complete address of its picture.
    const html = readFileSync(path.join(root, 'index.html'), 'utf8').replaceAll(
      '__ORIGIN__',
      config.APP_ORIGIN,
    );
    app.get('/{*path}', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.type('html').send(html);
    });
  }
  app.use(errorHandler(logger));
  return { app, routes: [...hooks.routes, ...api.routes] };
}
