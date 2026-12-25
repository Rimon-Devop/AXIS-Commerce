/**
 * How fast the API answers with far more orders than the demo has, on a fresh
 * database that is deleted afterwards: `pnpm exec tsx scripts/measure-api.ts`.
 */
import { performance } from 'node:perf_hooks';
import { createApp } from '../apps/api/src/app';
import { loadConfig } from '../apps/api/src/config';
import { connect, disconnect } from '../apps/api/src/db/connect';
import { Order, StoreModel } from '../apps/api/src/db/models';
import { buildSeed } from '../apps/api/src/seed/data';
import { loadSeed } from '../apps/api/src/seed/load';
import { hashPassword } from '../apps/api/src/services/auth';
import { startReplicaSet } from './mongo';

const COPIES = 200;
const TIMES = 40;
const PASSWORD = 'only for local measurements';
const ORIGIN = 'http://127.0.0.1:4555';

const mongo = await startReplicaSet();
const config = loadConfig({
  NODE_ENV: 'test',
  APP_ORIGIN: ORIGIN,
  MONGODB_URI: mongo.getUri('measure'),
  SESSION_SECRET: 'only-used-for-local-measurements-000',
  DEMO_MODE: 'true',
});
await connect(config.MONGODB_URI);
await loadSeed(buildSeed(await hashPassword(PASSWORD)));

const store = await StoreModel.findOne({ slug: 'tarnwood-home' }).orFail().lean();
const orders = await Order.find({ storeId: store._id }).lean();
const DAY = 86_400_000;
for (let copy = 1; copy <= COPIES; copy++) {
  await Order.collection.insertMany(
    orders.map((order, i) => ({
      ...order,
      _id: new Order()._id,
      externalId: null,
      orderNo: `AX-${copy}-${i}`,
      // Spread over about three years before the demo.
      orderedAt: new Date(order.orderedAt.getTime() - (copy % 36) * 30 * DAY),
    })),
  );
}
const total = await Order.countDocuments({ storeId: store._id });
console.log(`${total} orders in one store, ${TIMES} requests each, one after another`);

const server = createApp(config, { requestLimit: 1e6 }).app.listen(4555, '127.0.0.1');
const login = await fetch(`${ORIGIN}/api/v1/auth/login`, {
  method: 'POST',
  headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'owner@example.test', password: PASSWORD }),
});
const cookie = login.headers.get('set-cookie')?.split(';')[0] ?? '';
const month = 'store=tarnwood-home&from=2026-11-01&to=2026-11-30';
const year = 'store=tarnwood-home&from=2025-12-01&to=2026-11-30';
const first = await Order.findOne({ storeId: store._id }).sort({ _id: 1 }).orFail().lean();
for (const path of [
  `dashboard/summary?${month}`,
  `dashboard/series?${month}`,
  'orders?store=tarnwood-home',
  'orders?store=tarnwood-home&q=AX-12',
  `orders/${String(first._id)}`,
  'orders/queues?store=tarnwood-home',
  `sales/trend?${year}`,
  `sales/products?${year}`,
  `reports/table?type=days&${year}`,
  'inventory?store=tarnwood-home',
  'audit-log',
]) {
  const times: number[] = [];
  for (let i = 0; i < TIMES; i++) {
    const start = performance.now();
    const answer = await fetch(`${ORIGIN}/api/v1/workspaces/tarnwood/${path}`, {
      headers: { Cookie: cookie },
    });
    await answer.arrayBuffer();
    if (!answer.ok) throw new Error(`${path}: ${answer.status}`);
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  const at = (share: number) => `${(times[Math.ceil(TIMES * share) - 1] ?? 0).toFixed(0)} ms`;
  console.log(
    path.replace(/[0-9a-f]{24}/, ':id').padEnd(66),
    at(0.5).padStart(7),
    at(0.95).padStart(7),
  );
}
server.closeAllConnections();
server.close();
await disconnect();
await mongo.stop();
