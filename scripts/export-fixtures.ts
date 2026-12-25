/** Writes the raw seed for scripts/expected_totals.py. No totals are calculated here. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { buildSeed, REFERENCE_AT } from '../apps/api/src/seed/data';

const seed = buildSeed('not-a-real-hash');
mkdirSync('test-results', { recursive: true });
writeFileSync(
  'test-results/raw-seed.json',
  JSON.stringify({
    referenceAt: REFERENCE_AT,
    stores: seed.stores,
    channels: seed.channels,
    balances: seed.balances,
    customers: seed.customers,
    orders: seed.orders,
    movements: seed.movements,
    returns: seed.returns,
    reservations: seed.reservations,
    sources: seed.sources,
    trackingEvents: seed.trackingEvents,
    deliveries: seed.deliveries,
    shopRecords: seed.shopRecords,
  }),
);
