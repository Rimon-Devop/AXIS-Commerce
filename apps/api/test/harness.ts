import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, inject } from 'vitest';
import type { Session } from '@axis/contracts';
import { createApp, type AppOptions } from '../src/app';
import { loadConfig } from '../src/config';
import { connect, disconnect } from '../src/db/connect';
import { JobModel } from '../src/db/models';
import { buildSeed } from '../src/seed/data';
import { loadSeed } from '../src/seed/load';
import { hashPassword } from '../src/services/auth';
import { runDue } from '../src/worker/worker';

export const ORIGIN = 'http://localhost:5173';
export const PASSWORD = 'correct horse battery';

export const makeApp = (env: NodeJS.ProcessEnv = {}, options: AppOptions = {}) =>
  createApp(
    loadConfig({
      NODE_ENV: 'test',
      APP_ORIGIN: ORIGIN,
      MONGODB_URI: inject('mongoUri'),
      SESSION_SECRET: 'test-secret-that-is-long-enough-000',
      DEMO_MODE: 'true',
      ...env,
    }),
    {
      signInLimit: 10_000,
      demoLimit: 10_000,
      checkoutLimit: 10_000,
      exportLimit: 10_000,
      eventLimit: 10_000,
      webhookLimit: 10_000,
      importLimit: 10_000,
      requestLimit: 100_000,
      ...options,
    },
  );

/** Each test file gets its own seeded database on the shared replica set. */
export function useSeededDatabase(): void {
  beforeAll(async () => {
    const uri = new URL(inject('mongoUri'));
    uri.pathname = `/test-${randomUUID().slice(0, 8)}`;
    await connect(uri.toString());
    await loadSeed(buildSeed(await hashPassword(PASSWORD)));
  });
  afterAll(disconnect);
}

type App = ReturnType<typeof makeApp>['app'];

export const signIn = async (app: App, email: string) =>
  user(
    app,
    await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email, password: PASSWORD })
      .expect(200),
  );

export const openDemo = async (app: App) =>
  user(app, await request(app).post('/api/v1/demo/sessions').set('Origin', ORIGIN).send({}));

function user(app: App, response: request.Response) {
  const cookie = (response.headers['set-cookie']?.[0] ?? '').split(';')[0] as string;
  const session = response.body as Session;
  const write =
    (method: 'post' | 'patch') =>
    (path: string, headers: Record<string, string> = {}) => {
      const agent = request(app);
      return agent[method](`/api/v1${path}`)
        .set({
          Cookie: cookie,
          Origin: ORIGIN,
          'X-CSRF-Token': session.csrfToken,
          'Idempotency-Key': randomUUID(),
          ...headers,
        })
        .type('json');
    };
  return {
    cookie,
    session,
    get: (path: string) => request(app).get(`/api/v1${path}`).set('Cookie', cookie),
    post: write('post'),
    patch: write('patch'),
  };
}

/** Does everything that waits, as if every planned delay had already passed. */
export async function work(options: { retries?: boolean } = {}): Promise<void> {
  if (options.retries) await JobModel.updateMany({ state: 'retrying' }, { dueAt: new Date(0) });
  await runDue();
}
