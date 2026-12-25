import type { Types } from 'mongoose';
import { stockState, type Currency } from '@axis/commerce-domain';
import { wooOrder, wooProduct } from '../woocommerce/invent';
import { normalizeOrder, reduceOrder, withoutPerson } from '../woocommerce/normalize';
import type { CatalogEntry } from './catalog';
import type { SeedOrder } from './data';
import type { Person, Row } from './ledger';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** Older orders of the other shop are never asked for again, so it need not hold them. */
const KEPT_ORDERS = 8;

interface Balance extends Row {
  variantId: Types.ObjectId;
  onHand: number;
  reorderPoint: number;
}
interface IntegrationPlan {
  workspaceId: Types.ObjectId;
  storeId: Types.ObjectId;
  storeKey: string;
  storeName: string;
  currency: Currency;
  prefix: string;
  lastSyncAt: Date;
  now: Date;
  taxBasisPoints: number;
  catalog: CatalogEntry[];
  /** Every order of the other shop, also those AXIS has not heard of. */
  orders: SeedOrder[];
  variants: { _id: Types.ObjectId; sku: string; label: string | null; priceMinor: number }[];
  balances: Balance[];
  customers: { _id: Types.ObjectId; emailNormalized: string }[];
  operator: Person;
  oid: (name: string) => Types.ObjectId;
  hex: (name: string) => string;
}
export interface IntegrationSeed {
  integrations: Row[];
  shopRecords: Row[];
  jobs: Row[];
  syncRuns: Row[];
  inbox: Row[];
  notifications: Row[];
}
export const NO_INTEGRATION: IntegrationSeed = {
  integrations: [],
  shopRecords: [],
  jobs: [],
  syncRuns: [],
  inbox: [],
  notifications: [],
};

const seconds = (time: number) => new Date(Math.floor(time / 1000) * 1000);

/**
 * The story of the imported store. AXIS synced it every morning until 27
 * November. That day the shop stopped answering, so what happened there since
 * is still missing here. The next sync brings it.
 */
export function buildIntegration(plan: IntegrationPlan) {
  const { workspaceId, storeId, storeKey, lastSyncAt, now, oid, hex, currency } = plan;
  const integrationId = oid(`${storeKey}:integration`);
  const name = `${plan.storeName} shop`;
  const base = { workspaceId, integrationId };
  const seed: IntegrationSeed = {
    integrations: [],
    shopRecords: [],
    jobs: [],
    syncRuns: [],
    inbox: [],
    notifications: [],
  };

  const known = plan.orders.filter((order) => order.orderedAt < lastSyncAt);
  const missed = plan.orders.filter((order) => order.orderedAt >= lastSyncAt);
  const payloadOf = (order: SeedOrder, status: string, modifiedAt: Date) => ({
    modifiedAt,
    payload: wooOrder({
      number: Number(order.externalId),
      status,
      currency,
      createdAt: order.orderedAt,
      modifiedAt,
      customer: {
        name: order.customerName,
        email: plan.customers.find((c) => c._id.equals(order.customerId))?.emailNormalized ?? '',
      },
      lines: order.items,
      shippingMinor: order.shippingMinor,
      taxBasisPoints: plan.taxBasisPoints,
    }),
  });

  // What the shop said when AXIS last listened.
  const sent = known.map((order) => {
    const at = Math.min(order.orderedAt.getTime() + 20 * HOUR, lastSyncAt.getTime() - 15 * MINUTE);
    const status = order.status === 'cancelled' ? 'cancelled' : 'completed';
    return payloadOf(order, status, seconds(Math.max(at, order.orderedAt.getTime())));
  });
  const orders = known.map((order, i) => {
    const source = normalizeOrder(reduceOrder(sent[i]?.payload), currency);
    return {
      ...order,
      sourceStatus: source.sourceStatus,
      sourceUpdatedAt: source.modifiedAt,
      sourceHash: source.hash,
    };
  });

  // What has happened there since.
  const later = missed.map((order, i) => {
    const left = missed.length - i;
    const status = left === 1 ? 'on-hold' : left <= 3 ? 'processing' : 'completed';
    const at = order.orderedAt.getTime() + (status === 'completed' ? 9 * HOUR : 2 * MINUTE);
    return payloadOf(order, status, seconds(Math.min(at, now.getTime() - 5 * MINUTE)));
  });
  const refunded = known.findLastIndex((order) => order.status === 'completed');
  const record = (kind: 'order' | 'product', number: number, modifiedAt: Date, payload: object) =>
    seed.shopRecords.push({
      _id: oid(`${storeKey}:shop:${kind}:${number}`),
      ...{ ...base, kind, number, modifiedAt, payload },
    });
  known.forEach((order, i) => {
    if (i < known.length - KEPT_ORDERS && i !== refunded) return;
    const { modifiedAt, payload } =
      i === refunded
        ? payloadOf(order, 'refunded', new Date(lastSyncAt.getTime() + 53 * HOUR))
        : (sent[i] as (typeof sent)[number]);
    record('order', Number(order.externalId), modifiedAt, payload);
  });
  missed.forEach((order, i) => {
    const { modifiedAt, payload } = later[i] as (typeof later)[number];
    record('order', Number(order.externalId), modifiedAt, payload);
  });

  const sold = (id: Types.ObjectId) =>
    missed
      .flatMap((order) => order.items)
      .filter((item) => item.variantId.equals(id))
      .reduce((sum, item) => sum + item.quantity, 0);
  const stockOf = (id: Types.ObjectId) => {
    const balance = plan.balances.find((item) => item.variantId.equals(id));
    return Math.max(0, (balance?.onHand ?? 0) - sold(id));
  };
  let number = 200;
  for (const entry of plan.catalog) {
    number += 1;
    const id = number;
    const { title, category } = entry;
    const own = plan.variants.filter((variant) => variant.sku.startsWith(`${entry.sku}-`));
    const single = own.length === 1 ? own[0] : undefined;
    const shared = { title, category, currency };
    record(
      'product',
      id,
      plan.lastSyncAt,
      wooProduct({
        ...shared,
        id,
        parentId: 0,
        type: single ? 'simple' : 'variable',
        option: null,
        sku: single?.sku ?? '',
        priceMinor: own[0]?.priceMinor ?? 0,
        stock: single ? stockOf(single._id) : null,
      }),
    );
    if (single) continue;
    for (const variant of own) {
      number += 1;
      record(
        'product',
        number,
        plan.lastSyncAt,
        wooProduct({
          ...shared,
          id: number,
          parentId: id,
          type: 'variation',
          option: variant.label,
          sku: variant.sku,
          priceMinor: variant.priceMinor,
          stock: stockOf(variant._id),
        }),
      );
    }
  }

  // Earlier syncs, each with what it really brought.
  const job = (key: string, at: Date, fields: Record<string, unknown>) => {
    const _id = oid(`${storeKey}:job:${key}`);
    const correlationId = `${hex(`${storeKey}:${key}`).slice(0, 8)}-seeded`;
    seed.jobs.push({
      _id,
      ...base,
      key: `seed:${storeKey}:${key}`,
      at,
      correlationId,
      limit: 4,
      ...fields,
    });
    return _id;
  };
  const done = (at: Date, ms: number) => [{ at, ok: true, ms }];
  const days = [2, 1, 0];
  for (const ago of days) {
    const at = new Date(lastSyncAt.getTime() - ago * 24 * HOUR);
    const from = new Date(at.getTime() - 24 * HOUR);
    const created = known.filter((order) => order.orderedAt >= from && order.orderedAt < at).length;
    const key = `sync:${ago}`;
    const runId = oid(`${storeKey}:run:${key}`);
    const jobId = job(key, at, {
      type: 'sync',
      title: `Sync with ${name}`,
      subjectId: runId,
      state: 'succeeded',
      attempts: done(at, 640 + ago * 85),
      result: `${created} new, 0 updated`,
    });
    seed.syncRuns.push({
      _id: runId,
      ...base,
      jobId,
      state: 'succeeded',
      startedBy: plan.operator.name,
      startedAt: at,
      endedAt: at,
      pages: 1,
      seen: created,
      created,
    });
  }

  // The one that failed, with every try.
  const failedAt = new Date(lastSyncAt.getTime() + 6 * HOUR);
  const message = 'The shop did not answer in time (simulated).';
  const tries = [0, 16, 79, 325].map((after) => ({
    at: new Date(failedAt.getTime() + after * 1000),
    ok: false,
    ms: 10_000,
    category: 'timeout',
    message,
  }));
  const endedAt = new Date(failedAt.getTime() + 335_000);
  const runId = oid(`${storeKey}:run:failed`);
  const failed = job('sync:failed', failedAt, {
    type: 'sync',
    title: `Sync with ${name}`,
    subjectId: runId,
    state: 'dead',
    attempts: tries,
    result: message,
  });
  seed.syncRuns.push({
    _id: runId,
    ...base,
    jobId: failed,
    state: 'failed',
    startedBy: plan.operator.name,
    startedAt: failedAt,
    endedAt,
  });
  seed.notifications.push({
    _id: oid(`${storeKey}:notification:failed`),
    workspaceId,
    key: `job:${String(failed)}`,
    severity: 'critical',
    title: `Sync with ${name} stopped`,
    body: `${message} All 4 tries failed.`,
    at: endedAt,
    audience: 'activity:read',
    target: { kind: 'job', id: String(failed) },
  });

  // Two webhooks from the days when they still arrived, one of them twice.
  known.slice(-2).forEach((order, i) => {
    const receivedAt = new Date(order.orderedAt.getTime() + 4000);
    const inboxId = oid(`${storeKey}:inbox:${i}`);
    const jobId = job(`webhook:${i}`, receivedAt, {
      type: 'webhook',
      title: `Order ${order.externalId} from ${name}`,
      subjectId: inboxId,
      state: 'succeeded',
      attempts: done(new Date(receivedAt.getTime() + 1000), 41 + i * 12),
      result: 'New order saved',
    });
    const { payload } = payloadOf(order, 'processing', order.orderedAt);
    seed.inbox.push({
      _id: inboxId,
      ...base,
      jobId,
      topic: 'order.created',
      deliveryId: hex(`${storeKey}:delivery:${i}`).slice(0, 32),
      receivedAt,
      repeats: i,
      outcome: 'created',
      payload: withoutPerson(reduceOrder(payload)),
      orderNumber: order.externalId,
    });
  });

  const lastEvent = known.at(-1);
  seed.integrations.push({
    _id: integrationId,
    workspaceId,
    storeId,
    provider: 'woocommerce',
    mode: 'simulated',
    ref: hex(`${storeKey}:webhook`).slice(0, 24),
    name,
    orderPrefix: plan.prefix,
    cursorAt: seconds(lastSyncAt.getTime() - 15 * MINUTE),
    lastEventAt: lastEvent ? new Date(lastEvent.orderedAt.getTime() + 4000) : null,
    problem: { category: 'timeout', message, at: endedAt },
  });
  return { orders, seed };
}

/** The alert a product in short supply would have caused when it fell. */
export function lowStockAlert(
  plan: {
    workspaceId: Types.ObjectId;
    storeId: Types.ObjectId;
    key: string;
    title: string;
    sku: string;
    location: string;
    oid: (name: string) => Types.ObjectId;
    hex: (name: string) => string;
  },
  balance: { _id: Types.ObjectId; onHand: number; reserved: number; reorderPoint: number },
  at: Date,
): Pick<IntegrationSeed, 'jobs' | 'notifications'> {
  const { workspaceId, storeId, key, title, sku, location, oid, hex } = plan;
  const available = balance.onHand - balance.reserved;
  const out = stockState(available, balance.reorderPoint) === 'out';
  const jobKey = `low:${String(balance._id)}:0`;
  return {
    jobs: [
      {
        _id: oid(`${key}:job:low`),
        workspaceId,
        type: 'lowStock',
        key: jobKey,
        title: `Low-stock alert for ${sku}`,
        subjectId: balance._id,
        correlationId: `${hex(`${key}:low`).slice(0, 8)}-seeded`,
        state: 'succeeded',
        at,
        limit: 4,
        attempts: [{ at, ok: true, ms: 18 }],
        result: `Alert shown: ${available} available at ${location}`,
      },
    ],
    notifications: [
      {
        _id: oid(`${key}:notification:low`),
        workspaceId,
        key: jobKey,
        severity: out ? 'critical' : 'warning',
        title: out ? `${title} is out of stock` : `${title} is running low`,
        body: `${available} available at ${location}. The reorder point is ${balance.reorderPoint}.`,
        at,
        audience: 'inventory:read',
        target: { kind: 'inventory', id: sku },
        storeId,
      },
    ],
  };
}
