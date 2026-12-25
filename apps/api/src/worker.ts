import { loadConfig } from './config';
import { connect, createIndexes, disconnect } from './db/connect';
import { logger } from './logger';
import { startWorker } from './worker/worker';

/** The background worker, a process of its own. Several can run side by side. */
async function main(): Promise<void> {
  const config = loadConfig();
  await connect(config.MONGODB_URI);
  await createIndexes();
  const worker = startWorker({ concurrency: config.WORKER_CONCURRENCY });
  logger.info({ concurrency: config.WORKER_CONCURRENCY }, 'Worker ready');
  const stop = () => {
    // A job that takes longer is taken up by another worker once its lease ends.
    setTimeout(() => process.exit(1), 20_000).unref();
    void worker
      .stop()
      .then(disconnect)
      .then(() => process.exit(0));
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}

main().catch((error: unknown) => {
  logger.fatal(error instanceof Error ? error.message : 'Startup failed');
  process.exit(1);
});
