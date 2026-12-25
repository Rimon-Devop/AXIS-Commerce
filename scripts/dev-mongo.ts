/** Local database without Docker. Data stays in .mongo-data. */
import path from 'node:path';
import { startReplicaSet } from './mongo';

const port = Number(process.env.MONGO_PORT ?? 27017);
const server = await startReplicaSet({ port, dbPath: path.resolve('.mongo-data') });
console.log(`MongoDB replica set rs0 is ready on 127.0.0.1:${port}. Press Ctrl+C to stop.`);
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void server.stop({ doCleanup: false }).then(() => process.exit(0)));
}
setInterval(() => undefined, 60_000);
