import type { PipelineStage } from 'mongoose';
import {
  addDays,
  averageOrderValue,
  coverage,
  dayInZone,
  ELIGIBLE_ORDER_STATUSES,
  listDays,
  previousPeriod,
  relativeChange,
  utcRange,
  type Currency,
} from '@axis/commerce-domain';
import type {
  Comparison,
  SalesChannels,
  SalesProducts,
  SalesProductsQuery,
  SalesQuery,
  SalesSummary,
  SalesTrend,
  SalesTrendQuery,
} from '@axis/contracts';
import type { StoreDoc } from '../db/models';
import type { WorkspaceScope } from '../db/scope';
import { notFound } from '../http/errors';
import { oid, requireStore } from './shared';

type Period = { from: string; to: string };
/** What a sales figure covers. Every figure and report starts from one of these. */
export interface Selection extends Period {
  store: StoreDoc;
  channelId?: ReturnType<typeof oid>;
}

/** Resolves the store and the channel inside the workspace. */
export async function select(
  scope: WorkspaceScope,
  query: Period & { store: string; channel?: string | undefined },
): Promise<Selection> {
  const store = await requireStore(scope, query.store);
  const { from, to } = query;
  if (!query.channel) return { store, from, to };
  const channel = await scope.findOne('Channel', {
    _id: oid(query.channel),
    storeId: store._id,
  });
  if (!channel) throw notFound('Channel not found.');
  return { store, from, to, channelId: channel._id };
}

/** Orders placed on the selected days in the store's time zone, whatever their status. */
function placedFilter({ store, from, to, channelId }: Selection) {
  const { start, end } = utcRange(from, to, store.timezone);
  return {
    storeId: store._id,
    ...(channelId ? { channelId } : {}),
    orderedAt: { $gte: start, $lt: end },
  };
}
/** The one definition of an order that counts as a sale. */
export const salesFilter = (selection: Selection) => ({
  ...placedFilter(selection),
  status: { $in: [...ELIGIBLE_ORDER_STATUSES] },
});

const sum = (field: string) => ({ $sum: `$${field}` });
const GOODS = {
  orderCount: { $sum: 1 },
  units: sum('units'),
  grossMinor: sum('merchandiseMinor'),
  discountMinor: sum('discountMinor'),
  returnedMinor: sum('returnedMinor'),
};
interface Goods {
  orderCount: number;
  units: number;
  grossMinor: number;
  discountMinor: number;
  returnedMinor: number;
}
const NOTHING: Goods = {
  orderCount: 0,
  units: 0,
  grossMinor: 0,
  discountMinor: 0,
  returnedMinor: 0,
};

/** Orders and units stay as they were sold. A return only lowers the amount. */
const figures = ({ orderCount, units, grossMinor, discountMinor, returnedMinor }: Goods) => {
  const netMinor = grossMinor - discountMinor - returnedMinor;
  return {
    orderCount,
    units,
    grossMinor,
    discountMinor,
    returnedMinor,
    netMinor,
    averageOrderMinor: averageOrderValue(netMinor, orderCount),
  };
};
export type Figures = ReturnType<typeof figures>;

const add = (rows: Goods[]): Goods =>
  rows.reduce(
    (total, row) => ({
      orderCount: total.orderCount + row.orderCount,
      units: total.units + row.units,
      grossMinor: total.grossMinor + row.grossMinor,
      discountMinor: total.discountMinor + row.discountMinor,
      returnedMinor: total.returnedMinor + row.returnedMinor,
    }),
    NOTHING,
  );

const currencyOf = ({ store }: Selection) => store.currency as Currency;
const earlier = (selection: Selection): Selection => ({
  ...selection,
  ...previousPeriod(selection.from, selection.to),
});

/** Whether the store has records for the whole earlier period. */
export async function compare(scope: WorkspaceScope, selection: Selection): Promise<Comparison> {
  const { store } = selection;
  const [first] = await scope.aggregate<{ orderedAt: Date }>('Order', { storeId: store._id }, [
    { $sort: { orderedAt: 1 } },
    { $limit: 1 },
    { $project: { orderedAt: 1 } },
  ]);
  const recordsFrom = first ? dayInZone(first.orderedAt, store.timezone) : null;
  return {
    coverage: coverage(previousPeriod(selection.from, selection.to), recordsFrom),
    recordsFrom,
  };
}
export const changeAgainst =
  (comparison: Comparison) =>
  (now: number | null, before: number | null): number | null =>
    comparison.coverage === 'complete' ? relativeChange(now, before) : null;

export async function totals(scope: WorkspaceScope, selection: Selection) {
  const [row] = await scope.aggregate<
    Goods &
      Record<'shippingMinor' | 'taxMinor' | 'totalMinor' | 'unpaidMinor' | 'unpaidCount', number>
  >('Order', salesFilter(selection), [
    {
      $group: {
        _id: null,
        ...GOODS,
        shippingMinor: sum('shippingMinor'),
        taxMinor: sum('taxMinor'),
        totalMinor: sum('totalMinor'),
        unpaidMinor: {
          $sum: { $cond: [{ $eq: ['$paymentStatus', 'unpaid'] }, '$totalMinor', 0] },
        },
        unpaidCount: { $sum: { $cond: [{ $eq: ['$paymentStatus', 'unpaid'] }, 1, 0] } },
      },
    },
  ]);
  return {
    ...figures(row ?? NOTHING),
    shippingMinor: row?.shippingMinor ?? 0,
    taxMinor: row?.taxMinor ?? 0,
    totalMinor: row?.totalMinor ?? 0,
    unpaidMinor: row?.unpaidMinor ?? 0,
    unpaidCount: row?.unpaidCount ?? 0,
  };
}

export async function getSalesSummary(
  scope: WorkspaceScope,
  query: SalesQuery,
): Promise<SalesSummary> {
  const selection = await select(scope, query);
  const before = earlier(selection);
  const placed = placedFilter(selection);
  const [current, previous, comparison, cancelled, drafts] = await Promise.all([
    totals(scope, selection),
    totals(scope, before),
    compare(scope, selection),
    scope.aggregate<{ n: number }>('Order', { ...placed, status: 'cancelled' }, [{ $count: 'n' }]),
    scope.aggregate<{ n: number }>('Order', { ...placed, status: 'draft' }, [{ $count: 'n' }]),
  ]);
  const change = changeAgainst(comparison);
  return {
    currency: currencyOf(selection),
    period: { from: selection.from, to: selection.to },
    previousPeriod: { from: before.from, to: before.to },
    comparison,
    current,
    previous,
    change: {
      gross: change(current.grossMinor, previous.grossMinor),
      discount: change(current.discountMinor, previous.discountMinor),
      returned: change(current.returnedMinor, previous.returnedMinor),
      net: change(current.netMinor, previous.netMinor),
      orderCount: change(current.orderCount, previous.orderCount),
      units: change(current.units, previous.units),
      averageOrder: change(current.averageOrderMinor, previous.averageOrderMinor),
    },
    leftOut: { cancelled: cancelled[0]?.n ?? 0, drafts: drafts[0]?.n ?? 0 },
  };
}

/** One point per day or per seven days, with days without sales as zero. */
export async function salesPoints(scope: WorkspaceScope, selection: Selection, size: 1 | 7 = 1) {
  const { store, from, to } = selection;
  const rows = await scope.aggregate<Goods & { _id: string }>('Order', salesFilter(selection), [
    {
      $group: {
        _id: {
          $dateToString: { date: '$orderedAt', format: '%Y-%m-%d', timezone: store.timezone },
        },
        ...GOODS,
      },
    },
  ]);
  const byDay = new Map(rows.map((row) => [row._id, row]));
  const days = listDays(from, to);
  return Array.from({ length: Math.ceil(days.length / size) }, (_, index) => {
    const group = days.slice(index * size, (index + 1) * size);
    const first = group[0] as string;
    return {
      from: first,
      to: addDays(first, group.length - 1),
      ...figures(add(group.map((day) => byDay.get(day) ?? NOTHING))),
    };
  });
}

export async function getSalesTrend(
  scope: WorkspaceScope,
  query: SalesTrendQuery,
): Promise<SalesTrend> {
  const selection = await select(scope, query);
  const size = query.group === 'week' ? 7 : 1;
  const [current, previous, comparison] = await Promise.all([
    salesPoints(scope, selection, size),
    salesPoints(scope, earlier(selection), size),
    compare(scope, selection),
  ]);
  return { currency: currencyOf(selection), comparison, current, previous };
}

/** Adds share and change. Without a fair baseline neither the earlier value nor a change is given. */
function performance(now: Goods, before: Goods | undefined, net: number, comparison: Comparison) {
  const row = figures(now);
  const previousNetMinor =
    comparison.coverage === 'complete' ? figures(before ?? NOTHING).netMinor : null;
  return {
    ...row,
    share: net > 0 ? row.netMinor / net : null,
    previousNetMinor,
    change: changeAgainst(comparison)(row.netMinor, previousNetMinor),
  };
}

export async function salesByChannel(
  scope: WorkspaceScope,
  selection: Selection,
): Promise<SalesChannels> {
  const { store, channelId } = selection;
  const load = async (period: Selection) => {
    const rows = await scope.aggregate<Goods & { _id: unknown }>('Order', salesFilter(period), [
      { $group: { _id: '$channelId', ...GOODS } },
    ]);
    return new Map(rows.map((row) => [String(row._id), row]));
  };
  const [channels, now, before, comparison] = await Promise.all([
    scope.find('Channel', { storeId: store._id, ...(channelId ? { _id: channelId } : {}) }),
    load(selection),
    load(earlier(selection)),
    compare(scope, selection),
  ]);
  const net = figures(add([...now.values()])).netMinor;
  return {
    currency: currencyOf(selection),
    comparison,
    channels: channels
      .map(({ _id, name }) => ({
        id: String(_id),
        name,
        ...performance(now.get(String(_id)) ?? NOTHING, before.get(String(_id)), net, comparison),
      }))
      .sort((a, b) => b.netMinor - a.netMinor || a.name.localeCompare(b.name)),
  };
}
export const getSalesChannels = async (scope: WorkspaceScope, query: SalesQuery) =>
  salesByChannel(scope, await select(scope, query));

const LINE = {
  /** A variant appears once per order, so lines and orders are the same count. */
  orderCount: { $sum: 1 },
  units: { $sum: { $subtract: ['$items.quantity', '$items.cancelledQuantity'] } },
  grossMinor: sum('items.lineMinor'),
  discountMinor: sum('items.discountMinor'),
  returnedMinor: sum('items.returnedMinor'),
};
const SORTS: Record<SalesProductsQuery['sort'], Record<string, 1 | -1>> = {
  net: { netMinor: -1, 'variant.sku': 1 },
  units: { units: -1, 'variant.sku': 1 },
  orders: { orderCount: -1, 'variant.sku': 1 },
  name: { 'product.title': 1, 'variant.sku': 1 },
};

export async function salesByProduct(
  scope: WorkspaceScope,
  selection: Selection,
  { sort, skip, limit }: { sort: SalesProductsQuery['sort']; skip: number; limit: number },
): Promise<SalesProducts> {
  const byVariant = (match: PipelineStage.FacetPipelineStage[] = []) => [
    { $unwind: '$items' },
    ...match,
    { $group: { _id: '$items.variantId', ...LINE } },
  ];
  const [[result], comparison] = await Promise.all([
    scope.aggregate<{
      all: { rows: number; net: number }[];
      items: (Goods & {
        _id: ReturnType<typeof oid>;
        variant: { sku: string; label: string | null; image: string | null };
        product: { _id: unknown; title: string; category: string };
      })[];
    }>('Order', salesFilter(selection), [
      ...byVariant(),
      {
        $set: {
          netMinor: {
            $subtract: ['$grossMinor', { $add: ['$discountMinor', '$returnedMinor'] }],
          },
        },
      },
      {
        $facet: {
          all: [{ $group: { _id: null, rows: { $sum: 1 }, net: sum('netMinor') } }],
          items: [
            ...scope.join('Variant', '_id', 'variant'),
            ...scope.join('Product', 'variant.productId', 'product'),
            { $sort: SORTS[sort] },
            { $skip: skip },
            { $limit: limit },
          ],
        },
      },
    ]),
    compare(scope, selection),
  ]);
  const items = result?.items ?? [];
  const earlierRows = await scope.aggregate<Goods & { _id: unknown }>(
    'Order',
    salesFilter(earlier(selection)),
    byVariant([{ $match: { 'items.variantId': { $in: items.map((item) => item._id) } } }]),
  );
  const before = new Map(earlierRows.map((row) => [String(row._id), row]));
  const all = result?.all[0];
  return {
    currency: currencyOf(selection),
    comparison,
    total: all?.rows ?? 0,
    items: items.map(({ _id, variant, product, ...goods }) => ({
      variantId: String(_id),
      productId: String(product._id),
      sku: variant.sku,
      title: variant.label ? `${product.title}, ${variant.label}` : product.title,
      category: product.category,
      image: variant.image,
      ...performance(goods, before.get(String(_id)), all?.net ?? 0, comparison),
    })),
  };
}
export const getSalesProducts = async (scope: WorkspaceScope, query: SalesProductsQuery) =>
  salesByProduct(scope, await select(scope, query), {
    sort: query.sort,
    skip: (query.page - 1) * query.limit,
    limit: query.limit,
  });
