import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import mongoose from 'mongoose';
import { beforeAll, describe, expect, it } from 'vitest';
import { MAX_EXPORT_ROWS } from '@axis/commerce-domain';
import type {
  Exports,
  Orders,
  Report,
  SalesChannels,
  SalesProducts,
  SalesSummary,
  SalesTrend,
} from '@axis/contracts';
import { AuditLog, Channel, Order, Product, StoreModel } from '../src/db/models';
import { makeApp, openDemo, signIn, useSeededDatabase } from './harness';

interface Sales {
  from: string;
  to: string;
  units: number;
  grossMinor: number;
  discountMinor: number;
  returnedMinor: number;
  netMinor: number;
  totalMinor: number;
  unpaidMinor: number;
  cancelled: number;
  drafts: number;
  products: Record<
    string,
    [orders: number, units: number, gross: number, discount: number, returned: number]
  >;
  ordersSha256: string;
}
interface Period {
  netSalesMinor: number;
  orderCount: number;
  days: Record<string, [number, number]>;
  channels: Record<string, [number, number]>;
}
// Calculated by scripts/expected_totals.py, which shares no code with the API.
const { stores } = JSON.parse(
  readFileSync(new URL('../../../tests/fixtures/expected-totals.json', import.meta.url), 'utf8'),
) as {
  stores: Record<
    string,
    {
      currency: string;
      recordsFrom: string;
      current: Period;
      previous: Period;
      sales: Sales;
      salesBefore: Sales;
    }
  >;
};

useSeededDatabase();
const { app } = makeApp();
type User = Awaited<ReturnType<typeof signIn>>;
const users: Record<string, User> = {};
beforeAll(async () => {
  users.tarnwood = await signIn(app, 'owner@example.test');
  users.northgate = await signIn(app, 'owner@northgate.example.test');
});

const NOVEMBER = { from: '2026-11-01', to: '2026-11-30' };
const workspaceOf = (store: string) => store.split('-')[0] as string;
async function read<T>(store: string, path: string, query: Record<string, string> = {}) {
  const workspace = workspaceOf(store);
  const params = new URLSearchParams({ store, ...NOVEMBER, ...query });
  const response = await (users[workspace] as User)
    .get(`/workspaces/${workspace}${path}?${params}`)
    .expect(200);
  return response.body as T;
}
const exportAs = (user: User, workspace: string, body: object, headers = {}) =>
  user.post(`/workspaces/${workspace}/reports/exports`, headers).send(body);
const download = async (store: string, type: string, extra: object = {}) =>
  exportAs(users[workspaceOf(store)] as User, workspaceOf(store), {
    type,
    store,
    ...NOVEMBER,
    ...extra,
  }).expect(200);

/** A small reader of its own, so the writer is not checked with its own code. */
function parseCsv(text: string): string[][] {
  expect(text.startsWith('\uFEFF')).toBe(true);
  expect(text.endsWith('\r\n')).toBe(true);
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 1; i < text.length; i += 1) {
    const char = text[i] as string;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') cell += text[(i += 1)];
      else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === ',' || char === '\r') {
      rows.at(-1)?.push(cell);
      cell = '';
    } else if (char === '\n') rows.push([]);
    else cell += char;
  }
  rows.pop();
  return rows;
}
const cents = (text: string | undefined) => {
  expect(text).toMatch(/^-?\d+\.\d\d$/);
  return Number(text?.replace('.', ''));
};
const column = (rows: string[][], label: string) => {
  const index = rows[0]?.findIndex((name) => name.startsWith(label)) ?? -1;
  expect(index).toBeGreaterThanOrEqual(0);
  return rows.slice(1).map((row) => row[index] as string);
};
const add = (values: number[]) => values.reduce((sum, value) => sum + value, 0);

describe.each(Object.entries(stores))('%s', (slug, store) => {
  const { sales, salesBefore } = store;
  const complete = store.recordsFrom <= salesBefore.from;

  it('goes from gross to net to total as calculated independently', async () => {
    const summary = await read<SalesSummary>(slug, '/sales/summary');
    expect(summary.currency).toBe(store.currency);
    for (const [actual, wanted, orders] of [
      [summary.current, sales, store.current.orderCount],
      [summary.previous, salesBefore, store.previous.orderCount],
    ] as const) {
      expect(actual).toMatchObject({
        orderCount: orders,
        units: wanted.units,
        grossMinor: wanted.grossMinor,
        discountMinor: wanted.discountMinor,
        returnedMinor: wanted.returnedMinor,
        netMinor: wanted.netMinor,
      });
    }
    const { current } = summary;
    expect(current.totalMinor).toBe(sales.totalMinor);
    // The totals of the orders stay as they were placed, whatever came back later.
    expect(
      current.netMinor + current.returnedMinor + current.shippingMinor + current.taxMinor,
    ).toBe(current.totalMinor);
    expect(current.unpaidMinor).toBe(sales.unpaidMinor);
    expect(summary.leftOut).toEqual({ cancelled: sales.cancelled, drafts: sales.drafts });
    if (complete) {
      expect(summary.change.gross).toBeCloseTo(sales.grossMinor / salesBefore.grossMinor - 1, 10);
    } else {
      expect(new Set(Object.values(summary.change))).toEqual(new Set([null]));
    }
  });

  it('groups by day and week without losing anything', async () => {
    const days = await read<SalesTrend>(slug, '/sales/trend');
    expect(days.current.map((point) => [point.from, point.netMinor, point.orderCount])).toEqual(
      days.current.map(({ from }) => [from, ...(store.current.days[from] ?? [0, 0])]),
    );
    expect(days.current).toHaveLength(30);
    const weeks = await read<SalesTrend>(slug, '/sales/trend', { group: 'week' });
    expect(weeks.current.map(({ from, to }) => [from, to])).toEqual([
      ['2026-11-01', '2026-11-07'],
      ['2026-11-08', '2026-11-14'],
      ['2026-11-15', '2026-11-21'],
      ['2026-11-22', '2026-11-28'],
      ['2026-11-29', '2026-11-30'],
    ]);
    expect(weeks.previous).toHaveLength(5);
    expect(add(weeks.current.map((point) => point.netMinor))).toBe(sales.netMinor);
    expect(add(weeks.previous.map((point) => point.grossMinor))).toBe(salesBefore.grossMinor);
  });

  it('splits by channel and narrows to one', async () => {
    const { channels } = await read<SalesChannels>(slug, '/sales/channels');
    expect(add(channels.map((row) => row.share ?? 0))).toBeCloseTo(1, 10);
    for (const row of channels) {
      const [net, orders] = store.current.channels[row.name] ?? [0, 0];
      expect([row.netMinor, row.orderCount]).toEqual([net, orders]);
      const before = store.previous.channels[row.name]?.[0] ?? 0;
      expect(row.previousNetMinor).toBe(complete ? before : null);
      const only = await read<SalesSummary>(slug, '/sales/summary', { channel: row.id });
      expect([only.current.netMinor, only.current.orderCount]).toEqual([net, orders]);
      const products = await read<SalesProducts>(slug, '/sales/products', {
        channel: row.id,
        limit: '100',
      });
      expect(add(products.items.map((item) => item.netMinor))).toBe(net);
    }
  });

  it('ranks every variant sold', async () => {
    const all: SalesProducts['items'] = [];
    for (let page = 1; ; page += 1) {
      const result = await read<SalesProducts>(slug, '/sales/products', {
        page: String(page),
        limit: '7',
      });
      expect(result.total).toBe(Object.keys(sales.products).length);
      all.push(...result.items);
      if (result.items.length < 7) break;
    }
    expect(
      Object.fromEntries(
        all.map((row) => [
          row.sku,
          [row.orderCount, row.units, row.grossMinor, row.discountMinor, row.returnedMinor],
        ]),
      ),
    ).toEqual(sales.products);
    const net = all.map((row) => row.netMinor);
    expect(net).toEqual([...net].sort((a, b) => b - a));
    for (const row of all) {
      const [, , gross, discount, returned] = salesBefore.products[row.sku] ?? [0, 0, 0, 0, 0];
      expect(row.previousNetMinor).toBe(complete ? gross - discount - returned : null);
    }
  });

  it('leads from a figure to exactly the orders behind it', async () => {
    const { items } = await read<SalesProducts>(slug, '/sales/products', { limit: '3' });
    for (const row of items) {
      const orders = await read<Orders>(slug, '/orders', { status: 'sales', q: row.sku });
      expect(orders.total).toBe(row.orderCount);
    }
  });

  it.each(['days', 'channels', 'products', 'orders'])(
    'exports the %s report as it is shown',
    async (type) => {
      const response = await download(slug, type);
      expect(response.headers['content-type']).toBe('text/csv; charset=utf-8');
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.headers['content-disposition']).toBe(
        `attachment; filename=axis-${slug}-${type}-2026-11-01-to-2026-11-30.csv`,
      );
      const file = parseCsv(response.text);
      const pages: Report['rows'] = [];
      let table: Report;
      do {
        const page = String(pages.length / 25 + 1);
        table = await read<Report>(slug, '/reports/table', { type, page, limit: '25' });
        pages.push(...table.rows);
      } while (pages.length < table.total);

      expect(file[0]).toEqual(table.columns.map(({ label }) => label));
      expect(file).toHaveLength(table.total + 1);
      expect(file.every((row) => row.length === table.columns.length)).toBe(true);
      file.slice(1).forEach((row, r) =>
        row.forEach((cell, c) => {
          const shown = pages[r]?.cells[c];
          const kind = table.columns[c]?.kind;
          if (shown === null) expect(cell).toBe('');
          else if (kind === 'money') expect(cents(cell)).toBe(shown);
          else if (kind === 'percent') expect(Number(cell)).toBeCloseTo(Number(shown) * 100, 1);
          else expect(cell).toBe(String(shown));
        }),
      );
      expect(add(column(file, 'Net sales').map(cents))).toBe(sales.netMinor);
      expect(add(column(file, 'Gross sales').map(cents))).toBe(sales.grossMinor);
      expect(new Set(column(file, 'Currency'))).toEqual(new Set([store.currency]));
      const net = table.columns.findIndex(({ label }) => label === 'Net sales');
      expect(table.totals?.cells[net]).toBe(sales.netMinor);
    },
  );

  it('exports the same single orders as Python finds', async () => {
    const file = parseCsv((await download(slug, 'orders')).text);
    const [number, placed, net, total] = ['Order', 'Placed', 'Net sales', 'Total'].map((label) =>
      column(file, label),
    ) as [string[], string[], string[], string[]];
    const written = number.map((no, i) => [no, placed[i], net[i], total[i]].join(',')).join('\n');
    expect(createHash('sha256').update(written).digest('hex')).toBe(sales.ordersSha256);
    expect(file[0]).not.toContain('Customer');
  });
});

describe('stores report', () => {
  const table = async (query: Record<string, string> = {}) => {
    const params = new URLSearchParams({ type: 'stores', ...NOVEMBER, ...query });
    return (await users.tarnwood?.get(`/workspaces/tarnwood/reports/table?${params}`).expect(200))
      ?.body as Report;
  };

  it('keeps currencies apart and never adds them', async () => {
    const all = await table();
    const net = all.columns.findIndex(({ label }) => label === 'Net sales');
    expect(all.rows.map((row) => [row.ref, row.currency, row.cells[net]])).toEqual(
      ['tarnwood-home', 'tarnwood-dhaka'].map((slug) => [
        slug,
        stores[slug]?.currency,
        stores[slug]?.sales.netMinor,
      ]),
    );
    expect(all.totals).toBeNull();
    const dollars = await table({ currency: 'USD' });
    expect(dollars.rows.map((row) => row.ref)).toEqual(['tarnwood-home']);
  });

  it('exports both stores with their currency on every row', async () => {
    const response = await exportAs(users.tarnwood as User, 'tarnwood', {
      type: 'stores',
      ...NOVEMBER,
    }).expect(200);
    const file = parseCsv(response.text);
    expect(column(file, 'Currency')).toEqual(['USD', 'BDT']);
    expect(column(file, 'Net sales').map(cents)).toEqual([
      stores['tarnwood-home']?.sales.netMinor,
      stores['tarnwood-dhaka']?.sales.netMinor,
    ]);
    expect(response.headers['content-disposition']).toContain('axis-tarnwood-all-stores-');
  });
});

describe('edges', () => {
  it('shows dates without orders as zero, without averages, shares or changes', async () => {
    const empty = { from: '2024-01-01', to: '2024-01-07' };
    const summary = await read<SalesSummary>('tarnwood-home', '/sales/summary', empty);
    expect(summary.current).toMatchObject({ netMinor: 0, orderCount: 0, averageOrderMinor: null });
    expect(summary.comparison).toEqual({ coverage: 'none', recordsFrom: '2026-09-26' });
    const { channels } = await read<SalesChannels>('tarnwood-home', '/sales/channels', empty);
    expect(channels).toHaveLength(3);
    expect(channels.every((row) => row.share === null && row.change === null)).toBe(true);
    const products = await read<SalesProducts>('tarnwood-home', '/sales/products', empty);
    expect(products).toMatchObject({ total: 0, items: [] });
    const file = parseCsv((await download('tarnwood-home', 'orders', empty)).text);
    expect(file).toHaveLength(1);
  });

  it('does not compare with a period that the records only partly cover', async () => {
    const at = (from: string, to: string) =>
      read<SalesSummary>('tarnwood-home', '/sales/summary', { from, to });
    // The first order is from 26 September.
    const partly = await at('2026-10-02', '2026-10-08');
    expect(partly.previousPeriod).toEqual({ from: '2026-09-25', to: '2026-10-01' });
    expect(partly.previous.orderCount).toBeGreaterThan(0);
    expect(partly.comparison.coverage).toBe('incomplete');
    expect(partly.change.net).toBeNull();
    const fully = await at('2026-10-03', '2026-10-09');
    expect(fully.comparison.coverage).toBe('complete');
    expect(fully.change.net).not.toBeNull();
  });

  it('has no change against a quiet but recorded period', async () => {
    const store = await StoreModel.findOne({ slug: 'northgate-supply' }).orFail();
    const quiet = Object.keys(stores['northgate-supply']?.current.days ?? {});
    // A day with orders that follows a recorded day without any.
    const day = quiet.find((key) => {
      const before = new Date(Date.parse(key) - 86_400_000).toISOString().slice(0, 10);
      return before >= '2026-11-03' && !quiet.includes(before);
    }) as string;
    const summary = await read<SalesSummary>('northgate-supply', '/sales/summary', {
      from: day,
      to: day,
    });
    expect(store.currency).toBe('USD');
    expect(summary.comparison.coverage).toBe('complete');
    expect(summary.current.orderCount).toBeGreaterThan(0);
    expect(summary.previous.orderCount).toBe(0);
    expect(summary.change.net).toBeNull();
  });

  it('counts only what was sent when the rest of an order was cancelled', async () => {
    const order = await Order.findOne({ status: 'completed', 'items.quantity': 3 }).orFail();
    const before = order.toObject();
    const item = order.items.find((line) => line.quantity === 3) as (typeof order.items)[number];
    const price = item.unitPriceMinor;
    const store = await StoreModel.findById(order.storeId).orFail();
    const day = order.orderedAt.toLocaleDateString('sv-SE', { timeZone: store.timezone });
    const get = () =>
      read<SalesProducts>(store.slug, '/sales/products', { from: day, to: day, limit: '100' });
    const units = async () =>
      (await get()).items.find((row) => row.sku === item.sku)?.units as number;
    const full = await units();
    item.cancelledQuantity = 1;
    item.lineMinor = price * 2;
    await order.save();
    expect(await units()).toBe(full - 1);
    await Order.replaceOne({ _id: order._id }, before);
  });

  it.each([
    ['a backwards range', { from: '2026-11-30', to: '2026-11-01' }],
    ['a range over a year', { from: '2024-01-01', to: '2026-01-01' }],
    ['a channel that is not an ID', { channel: 'storefront' }],
    ['an unknown filter', { workspaceId: 'abc' }],
  ])('rejects %s', async (_name, query) => {
    const params = new URLSearchParams({ store: 'tarnwood-home', ...NOVEMBER, ...query });
    await users.tarnwood?.get(`/workspaces/tarnwood/sales/summary?${params}`).expect(400);
  });

  it.each([
    ['no store', { type: 'days' }],
    ['a store in the stores report', { type: 'stores', store: 'tarnwood-home' }],
    ['a currency for one store', { type: 'days', store: 'tarnwood-home', currency: 'USD' }],
    ['an unknown report', { type: 'profit', store: 'tarnwood-home' }],
    ['a page', { type: 'days', store: 'tarnwood-home', page: 1 }],
  ])('refuses an export with %s', async (_name, body) => {
    await exportAs(users.tarnwood as User, 'tarnwood', { ...NOVEMBER, ...body }).expect(400);
  });

  it('refuses a channel of another store or workspace', async () => {
    for (const slug of ['tarnwood-dhaka', 'northgate-supply']) {
      const store = await StoreModel.findOne({ slug }).orFail();
      const channel = String((await Channel.findOne({ storeId: store._id }).orFail())._id);
      const body = { type: 'orders', store: 'tarnwood-home', channel, ...NOVEMBER };
      await exportAs(users.tarnwood as User, 'tarnwood', body).expect(404);
      for (const path of ['sales/summary', 'sales/trend', 'sales/channels', 'sales/products']) {
        const params = new URLSearchParams({ store: 'tarnwood-home', ...NOVEMBER, channel });
        await users.tarnwood?.get(`/workspaces/tarnwood/${path}?${params}`).expect(404);
      }
    }
  });
});

describe('exports', () => {
  const days = { type: 'days', store: 'tarnwood-home', ...NOVEMBER };

  it('records who took what, once per request', async () => {
    const user = await signIn(app, 'marketing@example.test');
    const count = () => AuditLog.countDocuments({ action: 'report.exported' });
    const before = await count();
    const key = { 'Idempotency-Key': 'export-once-0000000001' };
    const first = await exportAs(user, 'tarnwood', days, key).expect(200);
    const again = await exportAs(user, 'tarnwood', days, key).expect(200);
    expect(again.text).toBe(first.text);
    expect(await count()).toBe(before + 1);
    await exportAs(user, 'tarnwood', { ...days, type: 'products' }, key).expect(409);
    const { items } = (await user.get('/workspaces/tarnwood/reports/exports').expect(200))
      .body as Exports;
    expect(items[0]).toMatchObject({
      summary: 'Sales by day, Tarnwood Home, 2026-11-01 to 2026-11-30, 30 rows',
      by: 'Milo Hart',
    });
    const other = (await users.northgate?.get('/workspaces/northgate/reports/exports').expect(200))
      ?.body as Exports;
    expect(other.items.every((item) => !item.summary.includes('Tarnwood'))).toBe(true);
  });

  it('gives single orders only to roles that see orders', async () => {
    const orders = { ...days, type: 'orders' };
    const marketing = await signIn(app, 'marketing@example.test');
    await exportAs(marketing, 'tarnwood', orders).expect(403);
    const params = new URLSearchParams(orders);
    await marketing.get(`/workspaces/tarnwood/reports/table?${params}`).expect(403);
    const operations = await signIn(app, 'operations@example.test');
    await exportAs(operations, 'tarnwood', orders).expect(200);
  });

  it('lets the shared demo read but not export', async () => {
    const demo = await openDemo(makeApp({ DEMO_MAX_COPIES: '0' }).app);
    await demo.get(`/workspaces/tarnwood/reports/table?${new URLSearchParams(days)}`).expect(200);
    await exportAs(demo, 'tarnwood', days).expect(403);
  });

  it('never writes a cell that a spreadsheet would run', async () => {
    const store = await StoreModel.findOne({ slug: 'tarnwood-home' }).orFail();
    const products = await Product.find({ storeId: store._id }).limit(4);
    const traps = [
      '=HYPERLINK("http://example.test","Mug")',
      ' +1+1',
      '@SUM(1)',
      'Bowl, "large"\nand blue',
    ];
    const titles = products.map((product) => product.title);
    for (const [i, product] of products.entries()) {
      await Product.updateOne({ _id: product._id }, { title: traps[i] });
    }
    const file = parseCsv((await download('tarnwood-home', 'products')).text);
    const names = column(file, 'Product');
    expect(names.some((name) => name.startsWith(`'=HYPERLINK("http://example.test","Mug")`))).toBe(
      true,
    );
    expect(names.some((name) => name.includes('Bowl, "large"\nand blue'))).toBe(true);
    for (const row of file) {
      for (const cell of row) expect(cell).not.toMatch(/^\s*[=+@]|^\s*-(?!\d+\.\d\d$)/);
    }
    for (const [i, product] of products.entries()) {
      await Product.updateOne({ _id: product._id }, { title: titles[i] });
    }
  });

  it('refuses a file that would be too long instead of cutting it', async () => {
    const order = await Order.findOne({ orderNo: 'NG-1001' }).lean().orFail();
    const at = new Date('2025-06-01T12:00:00Z');
    const copies = Array.from({ length: MAX_EXPORT_ROWS + 1 }, (_, i) => ({
      ...order,
      _id: new mongoose.Types.ObjectId(),
      orderNo: `BULK-${i}`,
      status: 'completed',
      orderedAt: at,
    }));
    await Order.collection.insertMany(copies);
    const june = { from: '2025-06-01', to: '2025-06-01' };
    const body = { type: 'orders', store: 'northgate-supply', ...june };
    const response = await exportAs(users.northgate as User, 'northgate', body).expect(422);
    expect(response.body.error).toMatchObject({
      code: 'EXPORT_TOO_LARGE',
      message: 'This report has 10,001 rows. A file holds 10,000. Choose fewer days.',
    });
    await Order.deleteOne({ orderNo: 'BULK-0' });
    const full = await exportAs(users.northgate as User, 'northgate', body).expect(200);
    expect(parseCsv(full.text)).toHaveLength(MAX_EXPORT_ROWS + 1);
    await Order.deleteMany({ orderNo: /^BULK-/ });
  });

  it('limits how many files one address can take', async () => {
    const limited = makeApp({}, { exportLimit: 2 }).app;
    const user = await signIn(limited, 'owner@example.test');
    await exportAs(user, 'tarnwood', days).expect(200);
    await exportAs(user, 'tarnwood', days).expect(200);
    await exportAs(user, 'tarnwood', days).expect(429);
    await user.get('/workspaces/tarnwood/reports/exports').expect(200);
  });
});
