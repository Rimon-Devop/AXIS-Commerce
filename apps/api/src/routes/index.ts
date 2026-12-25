import type { Request, Response } from 'express';
import {
  attentionSchema,
  channelsSchema,
  loginSchema,
  lowStockQuery,
  lowStockSchema,
  ordersQuery,
  ordersSchema,
  periodQuery,
  seriesSchema,
  sessionSchema,
  storeQuery,
  summarySchema,
  workspaceSchema,
} from '@axis/contracts';
import type { Config } from '../config';
import { setSessionCookie } from '../http/middleware';
import type { Api } from '../http/router';
import type { ActiveSession, AuthService } from '../services/auth';
import {
  getAttention,
  getChannels,
  getLowStock,
  getSeries,
  getSummary,
} from '../services/dashboard';
import { listOrders } from '../services/orders';
import { describeWorkspace } from '../services/workspaces';

export function registerRoutes(api: Api, auth: AuthService, config: Config): void {
  /** A new sign-in always gets a new token, and the old one stops working. */
  const begin = async (req: Request, res: Response, session: ActiveSession) => {
    if (req.session) await auth.revoke(req.session.token);
    setSessionCookie(res, config, session);
    return auth.describe(session);
  };

  api.public(
    'post',
    '/auth/login',
    { summary: 'Sign in with email and password', body: loginSchema, response: sessionSchema },
    async ({ body, req, res }) => begin(req, res, await auth.login(body.email, body.password)),
  );
  api.public(
    'post',
    '/demo/sessions',
    { summary: 'Start a read-only demo session', response: sessionSchema },
    async ({ req, res }) => begin(req, res, await auth.startDemo()),
  );
  api.session(
    'get',
    '/auth/session',
    { summary: 'Current user, workspaces and CSRF token', response: sessionSchema },
    ({ session }) => auth.describe(session),
  );
  api.session('post', '/auth/logout', { summary: 'End this session' }, async ({ session, res }) => {
    await auth.revoke(session.token);
    setSessionCookie(res, config, null);
    return undefined;
  });

  api.workspace(
    'workspace:read',
    'get',
    '',
    { summary: 'Workspace, stores and your permissions', response: workspaceSchema },
    ({ scope }) => describeWorkspace(scope),
  );
  api.workspace(
    'overview:read',
    'get',
    '/dashboard/summary',
    {
      summary: 'Sales totals, comparison and open work',
      query: periodQuery,
      response: summarySchema,
    },
    ({ scope, query }) => getSummary(scope, query),
  );
  api.workspace(
    'overview:read',
    'get',
    '/dashboard/series',
    { summary: 'Daily sales with the previous period', query: periodQuery, response: seriesSchema },
    ({ scope, query }) => getSeries(scope, query),
  );
  api.workspace(
    'overview:read',
    'get',
    '/dashboard/channels',
    { summary: 'Sales by channel', query: periodQuery, response: channelsSchema },
    ({ scope, query }) => getChannels(scope, query),
  );
  api.workspace(
    'overview:read',
    'get',
    '/dashboard/attention',
    { summary: 'Open problems, worst first', query: storeQuery, response: attentionSchema },
    ({ scope, query }) => getAttention(scope, query),
  );
  api.workspace(
    'overview:read',
    'get',
    '/dashboard/low-stock',
    {
      summary: 'Stock at or below its reorder point',
      query: lowStockQuery,
      response: lowStockSchema,
    },
    ({ scope, query }) => getLowStock(scope, query),
  );
  api.workspace(
    'orders:read',
    'get',
    '/orders',
    { summary: 'Orders, newest first', query: ordersQuery, response: ordersSchema },
    ({ scope, query }) => listOrders(scope, query),
  );
}
