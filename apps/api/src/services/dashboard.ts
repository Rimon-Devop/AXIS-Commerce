import type { PipelineStage } from 'mongoose';
import {
  dayInZone,
  LATE_FULFILLMENT_HOURS,
  OPEN_FULFILLMENT_STATUSES,
  STALE_SYNC_HOURS,
  stockState,
} from '@axis/commerce-domain';
import type {
  Attention,
  AttentionItem,
  Channels,
  LowStock,
  PeriodQuery,
  SalesPoint,
  Series,
  Summary,
} from '@axis/contracts';
import type { StoreDoc } from '../db/models';
import type { WorkspaceScope } from '../db/scope';
import { getSalesChannels, getSalesSummary, getSalesTrend, select, type Figures } from './sales';
import { requireStore } from './shared';

const HOUR = 3_600_000;
export function openOrdersFilter(store: StoreDoc) {
  return {
    storeId: store._id,
    status: 'confirmed',
    fulfillmentStatus: { $in: [...OPEN_FULFILLMENT_STATUSES] },
  };
}

export const lateBefore = (scope: WorkspaceScope) =>
  new Date(scope.now().getTime() - LATE_FULFILLMENT_HOURS * HOUR);

const headline = (period: { from: string; to: string }, row: Figures) => ({
  period,
  netSalesMinor: row.netMinor,
  orderCount: row.orderCount,
  averageOrderMinor: row.averageOrderMinor,
});

export async function getSummary(scope: WorkspaceScope, query: PeriodQuery): Promise<Summary> {
  const { store } = await select(scope, query);
  const [sales, [open]] = await Promise.all([
    getSalesSummary(scope, query),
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
  return {
    currency: sales.currency,
    current: headline(sales.period, sales.current),
    previous: headline(sales.previousPeriod, sales.previous),
    comparison: sales.comparison,
    change: {
      netSales: sales.change.net,
      orderCount: sales.change.orderCount,
      averageOrder: sales.change.averageOrder,
    },
    openFulfillment: {
      count: open?.count ?? 0,
      lateCount: open?.late ?? 0,
      asOf: scope.now().toISOString(),
    },
  };
}

export async function getSeries(scope: WorkspaceScope, query: PeriodQuery): Promise<Series> {
  const trend = await getSalesTrend(scope, { ...query, group: 'day' });
  const { currency, comparison, current, previous } = trend;
  const points = (rows: SalesPoint[]) =>
    rows.map((row) => ({
      day: row.from,
      netSalesMinor: row.netMinor,
      orderCount: row.orderCount,
    }));
  return { currency, comparison, current: points(current), previous: points(previous) };
}

export async function getChannels(scope: WorkspaceScope, query: PeriodQuery): Promise<Channels> {
  const { currency, channels } = await getSalesChannels(scope, query);
  return {
    currency,
    channels: channels
      .filter((row) => row.orderCount > 0)
      .map(({ id, name, netMinor, orderCount }) => ({
        id,
        name,
        netSalesMinor: netMinor,
        orderCount,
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

/** Products at or below their reorder point, those that ran out counted apart. */
export async function lowStockCounts(scope: WorkspaceScope, store: StoreDoc) {
  const rows = await scope.aggregate<{ _id: boolean; count: number }>(
    'InventoryBalance',
    { storeId: store._id },
    [
      ...belowReorderPoint(scope),
      { $group: { _id: { $lte: ['$available', 0] }, count: { $sum: 1 } } },
    ],
  );
  const of = (out: boolean) => rows.find((row) => row._id === out)?.count ?? 0;
  return { low: of(false), out: of(true) };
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
