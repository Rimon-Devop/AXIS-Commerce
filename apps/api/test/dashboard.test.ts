import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Attention, Channels, LowStock, Orders, Series, Summary } from '@axis/contracts';
import { Order } from '../src/db/models';
import { buildSeed } from '../src/seed/data';
import { makeApp, signIn, useSeededDatabase } from './harness';

interface Period {
  from: string;
  to: string;
  netSalesMinor: number;
  orderCount: number;
  averageOrderMinor: number | null;
  days: Record<string, [number, number]>;
  channels: Record<string, [number, number]>;
}
interface Expected {
  orderDocuments: number;
  stores: Record<
    string,
    {
      currency: string;
      orders: number;
      current: Period;
      previous: Period;
      openFulfillment: number;
      lateFulfillment: number;
      unpaid: number;
      stockOut: number;
      stockLow: number;
      recordsFrom: string;
      lastOrders: string[];
    }
  >;
}

// Calculated by scripts/expected_totals.py, which shares no code with the API.
const expected = JSON.parse(
  readFileSync(new URL('../../../tests/fixtures/expected-totals.json', import.meta.url), 'utf8'),
) as Expected;

useSeededDatabase();
const { app } = makeApp();
type User = Awaited<ReturnType<typeof signIn>>;
const users: Record<string, User> = {};
beforeAll(async () => {
  users.tarnwood = await signIn(app, 'owner@example.test');
  users.northgate = await signIn(app, 'owner@northgate.example.test');
});

const NOVEMBER = 'from=2026-11-01&to=2026-11-30';
async function read<T>(store: string, path: string, query = ''): Promise<T> {
  const workspace = store.split('-')[0] as string;
  const response = await (users[workspace] as User)
    .get(`/workspaces/${workspace}${path}?store=${store}${query && `&${query}`}`)
    .expect(200);
  return response.body as T;
}

describe.each(Object.entries(expected.stores))('%s', (slug, store) => {
  const { current, previous } = store;

  it('returns the independently calculated totals', async () => {
    const summary = await read<Summary>(slug, '/dashboard/summary', NOVEMBER);
    expect(summary.currency).toBe(store.currency);
    for (const [actual, wanted] of [
      [summary.current, current],
      [summary.previous, previous],
    ] as const) {
      expect(actual).toEqual({
        period: { from: wanted.from, to: wanted.to },
        netSalesMinor: wanted.netSalesMinor,
        orderCount: wanted.orderCount,
        averageOrderMinor: wanted.averageOrderMinor,
      });
    }
    expect(summary.openFulfillment.count).toBe(store.openFulfillment);
    expect(summary.openFulfillment.lateCount).toBe(store.lateFulfillment);
    // A period the records do not cover from its first day is no fair baseline.
    const complete = store.recordsFrom <= previous.from;
    expect(summary.comparison).toEqual({
      coverage: complete ? 'complete' : store.recordsFrom <= previous.to ? 'incomplete' : 'none',
      recordsFrom: store.recordsFrom,
    });
    if (!complete || previous.orderCount === 0) {
      expect(summary.change).toEqual({ netSales: null, orderCount: null, averageOrder: null });
    } else {
      expect(summary.change.netSales).toBeCloseTo(
        current.netSalesMinor / previous.netSalesMinor - 1,
        10,
      );
    }
  });

  it('puts every order on the right local day and fills the gaps', async () => {
    const series = await read<Series>(slug, '/dashboard/series', NOVEMBER);
    expect(series.current).toHaveLength(30);
    expect(series.previous).toHaveLength(30);
    for (const [points, period] of [
      [series.current, current],
      [series.previous, previous],
    ] as const) {
      for (const point of points) {
        const [net, orders] = period.days[point.day] ?? [0, 0];
        expect([point.day, point.netSalesMinor, point.orderCount]).toEqual([
          point.day,
          net,
          orders,
        ]);
      }
    }
  });

  it('splits sales by channel without losing anything', async () => {
    const { channels } = await read<Channels>(slug, '/dashboard/channels', NOVEMBER);
    const actual = Object.fromEntries(
      channels.map((c) => [c.name, [c.netSalesMinor, c.orderCount]]),
    );
    expect(actual).toEqual(current.channels);
    expect(channels.reduce((sum, c) => sum + c.netSalesMinor, 0)).toBe(current.netSalesMinor);
  });

  it('lists exactly the stock at or below its reorder point', async () => {
    const stock = await read<LowStock>(slug, '/dashboard/low-stock', 'limit=50');
    expect(stock.total).toBe(store.stockLow + store.stockOut);
    expect(stock.items.filter((item) => item.state === 'out')).toHaveLength(store.stockOut);
    for (const item of stock.items) {
      expect(item.available).toBe(item.onHand - item.reserved);
      expect(item.available).toBeLessThanOrEqual(item.reorderPoint);
    }
  });

  it('counts the same problems in the attention list', async () => {
    const { items } = await read<Attention>(slug, '/dashboard/attention');
    const count = (kind: string) => items.find((item) => item.kind === kind)?.count ?? 0;
    expect(count('stock_out')).toBe(store.stockOut);
    expect(count('stock_low')).toBe(store.stockLow);
    expect(count('orders_late')).toBe(store.lateFulfillment);
    expect(count('payment_pending')).toBe(store.unpaid);
    expect(count('sync_stale')).toBe(slug.startsWith('tarnwood') ? 1 : 0);
  });

  it('filters orders that count as sales', async () => {
    const query = `${NOVEMBER}&status=sales&limit=100`;
    const sales = await read<Orders>(slug, '/orders', query);
    expect(sales.total).toBe(current.orderCount);
    const cancelled = await read<Orders>(slug, '/orders', 'status=cancelled&limit=100');
    expect(cancelled.items.every((order) => order.status === 'cancelled')).toBe(true);
  });

  it('pages through every order once, newest first', async () => {
    const seen: Orders['items'] = [];
    let cursor: string | null = '';
    while (cursor !== null) {
      const page: Orders = await read<Orders>(
        slug,
        '/orders',
        `limit=40${cursor && `&cursor=${cursor}`}`,
      );
      seen.push(...page.items);
      cursor = page.nextCursor;
    }
    expect(seen).toHaveLength(store.orders);
    expect(new Set(seen.map((order) => order.id)).size).toBe(store.orders);
    expect(seen.slice(0, 3).map((order) => order.orderNo)).toEqual(store.lastOrders);
    expect(seen.every((order) => order.currency === store.currency)).toBe(true);
    const times = seen.map((order) => order.placedAt);
    expect(times).toEqual([...times].sort().reverse());
  });

  it.each([
    ['open', store.openFulfillment],
    ['late', store.lateFulfillment],
    ['unpaid', store.unpaid],
  ])('filters the %s queue', async (queue, count) => {
    const { items } = await read<Orders>(slug, '/orders', `queue=${queue}&limit=100`);
    expect(items).toHaveLength(count);
  });
});

describe('edges', () => {
  it('shows an empty period as zero with no average', async () => {
    const summary = await read<Summary>(
      'tarnwood-home',
      '/dashboard/summary',
      'from=2025-01-01&to=2025-01-31',
    );
    expect(summary.current).toMatchObject({
      netSalesMinor: 0,
      orderCount: 0,
      averageOrderMinor: null,
    });
    expect(summary.change.averageOrder).toBeNull();
  });

  it('uses the store day at midnight, not the UTC day', async () => {
    const order = await Order.findOne({ orderNo: 'AX-1001' });
    const original = order?.orderedAt;
    const day = async (at: string) => {
      await Order.updateOne({ _id: order?._id }, { orderedAt: new Date(at), status: 'completed' });
      const query = 'from=2025-11-02&to=2025-11-02';
      const summary = await read<Summary>('tarnwood-home', '/dashboard/summary', query);
      return summary.current.orderCount;
    };
    // 2 November 2025 is a 25 hour day in New York.
    expect(await day('2025-11-02T03:59:59.999Z')).toBe(0);
    expect(await day('2025-11-02T04:00:00.000Z')).toBe(1);
    expect(await day('2025-11-03T04:59:59.999Z')).toBe(1);
    expect(await day('2025-11-03T05:00:00.000Z')).toBe(0);
    await Order.updateOne({ _id: order?._id }, { orderedAt: original });
  });

  it.each([
    ['a backwards range', 'from=2026-11-30&to=2026-11-01'],
    ['a range over a year', 'from=2024-01-01&to=2026-01-01'],
    ['a day that does not exist', 'from=2026-02-30&to=2026-03-01'],
    ['an unknown filter', `${NOVEMBER}&workspaceId=abc`],
    ['missing dates', ''],
  ])('rejects %s', async (_name, query) => {
    await (users.tarnwood as User)
      .get(`/workspaces/tarnwood/dashboard/summary?store=tarnwood-home&${query}`)
      .expect(400);
  });

  it.each([
    'store[$ne]=x',
    'store=tarnwood-home&store=tarnwood-dhaka',
    'store=tarnwood-home&limit=101',
    'store=tarnwood-home&cursor=bm90LWpzb24',
    'store=tarnwood-home&queue=everything',
  ])('rejects /orders?%s', async (query) => {
    await (users.tarnwood as User).get(`/workspaces/tarnwood/orders?${query}`).expect(400);
  });

  it('answers sales queries from an index', async () => {
    const { workspaceId, storeId } = await Order.findOne({ orderNo: 'AX-1001' }).orFail();
    const plan = await Order.aggregate([
      { $match: { workspaceId, storeId, orderedAt: { $gte: new Date('2026-11-01') } } },
    ]).explain('queryPlanner');
    expect(JSON.stringify(plan)).toContain('IXSCAN');
    expect(JSON.stringify(plan)).not.toContain('COLLSCAN');
  });

  it('builds the same seed every time', () => {
    const [a, b] = [buildSeed('x'), buildSeed('x')];
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.orders).toHaveLength(expected.orderDocuments);
  });
});
