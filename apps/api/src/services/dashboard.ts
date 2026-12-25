import type { PipelineStage } from 'mongoose';
import {
  averageOrderValue,
  coverage,
  dayInZone,
  ELIGIBLE_ORDER_STATUSES,
  LATE_FULFILLMENT_HOURS,
  listDays,
  OPEN_FULFILLMENT_STATUSES,
  previousPeriod,
  relativeChange,
  STALE_SYNC_HOURS,
  stockState,
  utcRange,
  type Currency,
} from '@axis/commerce-domain';
import type {
  Attention,
  AttentionItem,
  Channels,
  LowStock,
  PeriodQuery,
  Series,
  Summary,
} from '@axis/contracts';
import type { StoreDoc } from '../db/models';
import type { WorkspaceScope } from '../db/scope';
import { requireStore } from './shared';

/** The day of the first order, which is where this store's records begin. */
export async function recordsFrom(scope: WorkspaceScope, store: StoreDoc): Promise<string | null> {
  const [first] = await scope.aggregate<{ orderedAt: Date }>('Order', { storeId: store._id }, [
    { $sort: { orderedAt: 1 } },
    { $limit: 1 },
    { $project: { orderedAt: 1 } },
  ]);
  return first ? dayInZone(first.orderedAt, store.timezone) : null;
}

const HOUR = 3_600_000;
const netSales = { $sum: { $subtract: ['$merchandiseMinor', '$discountMinor'] } };

/** Orders that count as sales, placed on the given days in the store's time zone. */
function salesFilter(store: StoreDoc, period: { from: string; to: string }) {
  const { start, end } = utcRange(period.from, period.to, store.timezone);
  return {
    storeId: store._id,
    status: { $in: [...ELIGIBLE_ORDER_STATUSES] },
    orderedAt: { $gte: start, $lt: end },
  };
}

export function openOrdersFilter(store: StoreDoc) {
  return {
    storeId: store._id,
    status: 'confirmed',
    fulfillmentStatus: { $in: [...OPEN_FULFILLMENT_STATUSES] },
  };
}

export const lateBefore = (scope: WorkspaceScope) =>
  new Date(scope.now().getTime() - LATE_FULFILLMENT_HOURS * HOUR);

async function periodTotals(scope: WorkspaceScope, store: StoreDoc, period: PeriodRange) {
  const [row] = await scope.aggregate<{ net: number; orders: number }>(
    'Order',
    salesFilter(store, period),
    [{ $group: { _id: null, net: netSales, orders: { $sum: 1 } } }],
  );
  const netSalesMinor = row?.net ?? 0;
  const orderCount = row?.orders ?? 0;
  return {
    period,
    netSalesMinor,
    orderCount,
    averageOrderMinor: averageOrderValue(netSalesMinor, orderCount),
  };
}
type PeriodRange = { from: string; to: string };

export async function getSummary(scope: WorkspaceScope, query: PeriodQuery): Promise<Summary> {
  const store = await requireStore(scope, query.store);
  const period = { from: query.from, to: query.to };
  const earlier = previousPeriod(period.from, period.to);
  const [current, previous, begins, [open]] = await Promise.all([
    periodTotals(scope, store, period),
    periodTotals(scope, store, earlier),
    recordsFrom(scope, store),
    scope.aggregate<{ count: number; late: number }>('Order', openOrdersFilter(store), [
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          late: { $sum: { $cond: [{ $lte: ['$orderedAt', lateBefore(scope)] }, 1, 0] } },
        },
      },
    ]),
  ]);
  const covered = coverage(earlier, begins);
  const change = (now: number | null, before: number | null) =>
    covered === 'complete' ? relativeChange(now, before) : null;
  return {
    currency: store.currency as Currency,
    current,
    previous,
    comparison: { coverage: covered, recordsFrom: begins },
    change: {
      netSales: change(current.netSalesMinor, previous.netSalesMinor),
      orderCount: change(current.orderCount, previous.orderCount),
      averageOrder: change(current.averageOrderMinor, previous.averageOrderMinor),
    },
    openFulfillment: {
      count: open?.count ?? 0,
      lateCount: open?.late ?? 0,
      asOf: scope.now().toISOString(),
    },
  };
}

export async function getSeries(scope: WorkspaceScope, query: PeriodQuery): Promise<Series> {
  const store = await requireStore(scope, query.store);
  const load = async (period: PeriodRange) => {
    const rows = await scope.aggregate<{ _id: string; net: number; orders: number }>(
      'Order',
      salesFilter(store, period),
      [
        {
          $group: {
            _id: {
              $dateToString: { date: '$orderedAt', format: '%Y-%m-%d', timezone: store.timezone },
            },
            net: netSales,
            orders: { $sum: 1 },
          },
        },
      ],
    );
    const byDay = new Map(rows.map((row) => [row._id, row]));
    return listDays(period.from, period.to).map((day) => ({
      day,
      netSalesMinor: byDay.get(day)?.net ?? 0,
      orderCount: byDay.get(day)?.orders ?? 0,
    }));
  };
  const period = { from: query.from, to: query.to };
  const [current, previous] = await Promise.all([
    load(period),
    load(previousPeriod(period.from, period.to)),
  ]);
  return { currency: store.currency as Currency, current, previous };
}

export async function getChannels(scope: WorkspaceScope, query: PeriodQuery): Promise<Channels> {
  const store = await requireStore(scope, query.store);
  const rows = await scope.aggregate<{ name: string; net: number; orders: number }>(
    'Order',
    salesFilter(store, query),
    [
      { $group: { _id: '$channelId', net: netSales, orders: { $sum: 1 } } },
      ...scope.join('Channel', '_id', 'channel'),
      { $project: { name: '$channel.name', net: 1, orders: 1 } },
      { $sort: { net: -1, name: 1 } },
    ],
  );
  return {
    currency: store.currency as Currency,
    channels: rows.map((row) => ({
      name: row.name,
      netSalesMinor: row.net,
      orderCount: row.orders,
    })),
  };
}

/** Archived products no longer need restocking. */
const belowReorderPoint = (scope: WorkspaceScope): PipelineStage[] => [
  { $set: { available: { $subtract: ['$onHand', '$reserved'] } } },
  { $match: { $expr: { $lte: ['$available', '$reorderPoint'] } } },
  ...scope.join('Variant', 'variantId', 'variant'),
  ...scope.join('Product', 'variant.productId', 'product'),
  { $match: { 'variant.status': 'active', 'product.status': 'active' } },
];

export async function getLowStock(
  scope: WorkspaceScope,
  query: { store: string; limit: number },
): Promise<LowStock> {
  const store = await requireStore(scope, query.store);
  const [result] = await scope.aggregate<{
    count: { total: number }[];
    items: {
      onHand: number;
      reserved: number;
      available: number;
      reorderPoint: number;
      variant: { sku: string; label: string | null };
      product: { title: string };
      location: { name: string };
    }[];
  }>('InventoryBalance', { storeId: store._id }, [
    ...belowReorderPoint(scope),
    {
      $facet: {
        count: [{ $count: 'total' }],
        items: [
          { $sort: { available: 1, _id: 1 } },
          { $limit: query.limit },
          ...scope.join('Location', 'locationId', 'location'),
        ],
      },
    },
  ]);
  return {
    total: result?.count[0]?.total ?? 0,
    items: (result?.items ?? []).map((item) => ({
      sku: item.variant.sku,
      product: item.product.title,
      variant: item.variant.label,
      location: item.location.name,
      onHand: item.onHand,
      reserved: item.reserved,
      available: item.available,
      reorderPoint: item.reorderPoint,
      state: stockState(item.available, item.reorderPoint) === 'out' ? 'out' : 'low',
    })),
  };
}

const SEVERITY = { critical: 0, warning: 1, info: 2 } as const;

/** Problems open now, worst first. Stale syncs cover every store in the workspace. */
export async function getAttention(
  scope: WorkspaceScope,
  query: { store: string },
): Promise<Attention> {
  const store = await requireStore(scope, query.store);
  const now = scope.now();
  const first = (field: string) => ({ count: { $sum: 1 }, first: { $min: field } });
  type Row = { count: number; first: Date | null };

  const [stock, [late], [unpaid], stores] = await Promise.all([
    scope.aggregate<Row & { _id: boolean }>('InventoryBalance', { storeId: store._id }, [
      ...belowReorderPoint(scope),
      { $group: { _id: { $lte: ['$available', 0] }, ...first('$lowSince') } },
    ]),
    scope.aggregate<Row>(
      'Order',
      { ...openOrdersFilter(store), orderedAt: { $lte: lateBefore(scope) } },
      [{ $group: { _id: null, ...first('$orderedAt') } }],
    ),
    scope.aggregate<Row>(
      'Order',
      { storeId: store._id, status: 'confirmed', paymentStatus: 'unpaid' },
      [{ $group: { _id: null, ...first('$orderedAt') } }],
    ),
    scope.stores(),
  ]);

  const items: AttentionItem[] = [];
  const add = (
    kind: AttentionItem['kind'],
    severity: AttentionItem['severity'],
    count: number,
    openedAt: Date,
    subject: string | null = null,
  ) =>
    items.push({
      kind,
      severity,
      count,
      openedAt: openedAt.toISOString(),
      openedDay: dayInZone(openedAt, store.timezone),
      subject,
    });

  for (const row of stock) {
    if (row._id) add('stock_out', 'critical', row.count, row.first ?? now);
    else add('stock_low', 'warning', row.count, row.first ?? now);
  }
  if (late?.first) {
    const opened = new Date(late.first.getTime() + LATE_FULFILLMENT_HOURS * HOUR);
    add('orders_late', 'warning', late.count, opened);
  }
  if (unpaid?.first) add('payment_pending', 'info', unpaid.count, unpaid.first);
  for (const other of stores) {
    if (other.type !== 'imported' || !other.lastSyncAt) continue;
    const staleAt = new Date(other.lastSyncAt.getTime() + STALE_SYNC_HOURS * HOUR);
    if (staleAt <= now) add('sync_stale', 'warning', 1, staleAt, other.name);
  }
  items.sort(
    (a, b) => SEVERITY[a.severity] - SEVERITY[b.severity] || a.openedAt.localeCompare(b.openedAt),
  );
  return { items };
}
