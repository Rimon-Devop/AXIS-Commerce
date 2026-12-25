import { randomBytes, randomUUID } from 'node:crypto';
import path from 'node:path';
import { createApp } from './app';
import { loadConfig } from './config';
import { connect, createIndexes, disconnect } from './db/connect';
import { logger } from './logger';
import { buildSeed } from './seed/data';
import { fillWhenEmpty } from './seed/load';
import { hashPassword } from './services/auth';
import { keepSpare, removeExpiredCopies } from './services/demo';
import { startWorker } from './worker/worker';

async function main(): Promise<void> {
  const config = loadConfig();
  await connect(config.MONGODB_URI);
  await createIndexes();
  if (config.SEED_WHEN_EMPTY) {
    // Without a chosen password nobody can sign in to the sample accounts. The demo needs none.
    const password = process.env.SEED_USER_PASSWORD || randomBytes(24).toString('base64url');
    const filled = await fillWhenEmpty(async () => buildSeed(await hashPassword(password)));
    if (filled) logger.info('Empty database filled with the demo data');
  }
  const { app } = createApp(config, {
    webRoot: path.resolve(import.meta.dirname, '../../web/dist'),
  });
  const server = app.listen(config.PORT, (error) => {
    if (error) throw error;
    logger.info({ port: config.PORT, demo: config.DEMO_MODE }, 'API ready');
  });
  const worker = config.RUN_WORKER ? startWorker({ concurrency: config.WORKER_CONCURRENCY }) : null;
  // Copies are also removed whenever a new one is opened. This catches quiet days.
  setInterval(() => {
    removeExpiredCopies().catch((err: unknown) => logger.error({ err }, 'Demo cleanup failed'));
  }, 5 * 60_000).unref();
  let preparing = false;
  if (config.DEMO_MODE && config.DEMO_SPARE_COPY) {
    const version = process.env.RENDER_GIT_COMMIT || randomUUID();
    const prepare = () => {
      if (preparing) return;
      preparing = true;
      keepSpare(version, config.DEMO_MAX_COPIES)
        .catch((err: unknown) => logger.error({ err }, 'Preparing a demo copy failed'))
        .finally(() => (preparing = false));
    };
    prepare();
    setInterval(prepare, 60_000).unref();
  }
  const stop = () => {
    const closed = new Promise((done) => server.close(done));
    void Promise.all([closed, worker?.stop()])
      .then(disconnect)
      .then(() => process.exit(0));
    setTimeout(() => process.exit(1), worker ? 20_000 : 10_000).unref();
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}

main().catch((error: unknown) => {
  logger.fatal(error instanceof Error ? error.message : 'Startup failed');
  process.exit(1);
});
