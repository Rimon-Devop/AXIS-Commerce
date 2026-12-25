import path from 'node:path';
import { createApp } from './app';
import { loadConfig } from './config';
import { connect, createIndexes, disconnect } from './db/connect';
import { logger } from './logger';
import { removeExpiredCopies } from './services/demo';
import { startDispatcher } from './services/dispatch';

async function main(): Promise<void> {
  const config = loadConfig();
  await connect(config.MONGODB_URI);
  await createIndexes();
  const { app } = createApp(config, {
    webRoot: path.resolve(import.meta.dirname, '../../web/dist'),
  });
  const server = app.listen(config.PORT, (error) => {
    if (error) throw error;
    logger.info({ port: config.PORT, demo: config.DEMO_MODE }, 'API ready');
  });
  // Copies are also removed whenever a new one is opened. This catches quiet days.
  setInterval(() => {
    removeExpiredCopies().catch((err: unknown) => logger.error({ err }, 'Demo cleanup failed'));
  }, 5 * 60_000).unref();
  startDispatcher((err) => logger.error({ err }, 'Event dispatch failed'));
  const stop = () => {
    server.close(() => void disconnect().then(() => process.exit(0)));
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}

main().catch((error: unknown) => {
  logger.fatal(error instanceof Error ? error.message : 'Startup failed');
  process.exit(1);
});
