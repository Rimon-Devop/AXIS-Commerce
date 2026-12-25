/** Serves the built web app and the API on a fresh, seeded replica set. */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createApp } from '../apps/api/src/app';
import { loadConfig } from '../apps/api/src/config';
import { connect, disconnect } from '../apps/api/src/db/connect';
import { buildSeed } from '../apps/api/src/seed/data';
import { loadSeed } from '../apps/api/src/seed/load';
import { hashPassword } from '../apps/api/src/services/auth';
import { startWorker } from '../apps/api/src/worker/worker';
import { E2E_ORIGIN, E2E_PASSWORD, E2E_PORT } from '../tests/e2e/settings';
import { startReplicaSet } from './mongo';

const webRoot = path.resolve('apps/web/dist');
if (!existsSync(webRoot)) throw new Error('Run pnpm build first.');

const mongo = await startReplicaSet();
const config = loadConfig({
  NODE_ENV: 'test',
  APP_ORIGIN: E2E_ORIGIN,
  MONGODB_URI: mongo.getUri('e2e'),
  SESSION_SECRET: 'only-used-by-the-end-to-end-server-000',
  DEMO_MODE: 'true',
  DEMO_MAX_COPIES: '200',
});
await connect(config.MONGODB_URI);
await loadSeed(buildSeed(await hashPassword(E2E_PASSWORD)));
const { app } = createApp(config, {
  webRoot,
  signInLimit: 10_000,
  demoLimit: 10_000,
  checkoutLimit: 10_000,
  exportLimit: 10_000,
  eventLimit: 10_000,
  webhookLimit: 10_000,
  importLimit: 10_000,
  requestLimit: 100_000,
});
const worker = startWorker({ poll: 200, planEvery: 1000 });
const server = app.listen(E2E_PORT, '127.0.0.1');
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.closeAllConnections();
    server.close();
    void worker
      .stop()
      .then(disconnect)
      .then(() => mongo.stop())
      .then(() => process.exit(0));
  });
}
