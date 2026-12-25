import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { JobError } from '../src/woocommerce/errors';
import { httpTransport, isPublicAddress, type ShopConnection } from '../src/woocommerce/http';
import { wooOrder } from '../src/woocommerce/invent';
import {
  normalizeOrder,
  normalizeProduct,
  reduceOrder,
  withoutPerson,
} from '../src/woocommerce/normalize';
import { createReader } from '../src/woocommerce/reader';
import { sign, signatureMatches } from '../src/woocommerce/signature';
import documented from './fixtures/woocommerce-order.json';

/** What went wrong, as category and text. */
async function failure(run: () => unknown): Promise<[string, string]> {
  try {
    await run();
  } catch (error) {
    if (error instanceof JobError) return [error.category, error.message];
    throw error;
  }
  throw new Error('Nothing went wrong');
}

describe('an order in the documented format', () => {
  it('is understood as WooCommerce describes it', () => {
    const order = normalizeOrder(documented, 'USD');
    expect(order).toMatchObject({
      externalId: '727',
      number: '727',
      sourceStatus: 'processing',
      status: 'confirmed',
      payment: 'simulatedPaid',
      fulfillment: 'unfulfilled',
      createdAt: new Date('2017-03-22T19:28:02Z'),
      modifiedAt: new Date('2017-03-22T19:28:08Z'),
      customer: { name: 'John Doe', email: 'john.doe@example.com' },
      merchandiseMinor: 1800,
      discountMinor: 0,
      shippingMinor: 1000,
      taxMinor: 135,
      totalMinor: 2935,
    });
    expect(order.lines).toEqual([
      expect.objectContaining({ sku: 'Foo1', quantity: 2, unitPriceMinor: 300, lineMinor: 600 }),
      expect.objectContaining({ sku: 'Bar3', quantity: 1, unitPriceMinor: 1200 }),
    ]);
  });

  it('is reduced to what AXIS needs before anything is stored', () => {
    const text = JSON.stringify(reduceOrder(documented));
    for (const secret of ['555-5555', '969 Market', '94103', 'order_key', 'customer_ip_address']) {
      expect(text).not.toContain(secret);
    }
    // Nothing the adapter reads was lost on the way.
    expect(normalizeOrder(reduceOrder(documented), 'USD')).toEqual(
      normalizeOrder(documented, 'USD'),
    );
    const kept = JSON.stringify(withoutPerson(reduceOrder(documented)));
    expect(kept).not.toMatch(/John|Doe|example\.com/);
  });

  it('survives any input without failing while it is reduced', () => {
    for (const odd of [null, 7, 'x', [], { line_items: 'no' }, { billing: 3, id: { $gt: 1 } }]) {
      expect(() => reduceOrder(odd)).not.toThrow();
    }
    expect(
      JSON.stringify(reduceOrder({ id: { $gt: 1 }, number: 'x'.repeat(9999) })).length,
    ).toBeLessThan(500);
  });

  it.each([
    ['pending', 'confirmed', 'unpaid', 'unfulfilled'],
    ['on-hold', 'confirmed', 'unpaid', 'unfulfilled'],
    ['processing', 'confirmed', 'simulatedPaid', 'unfulfilled'],
    ['completed', 'completed', 'simulatedPaid', 'fulfilled'],
    ['cancelled', 'cancelled', 'voided', 'unfulfilled'],
    ['refunded', 'cancelled', 'voided', 'unfulfilled'],
    ['failed', 'cancelled', 'voided', 'unfulfilled'],
    ['trash', 'cancelled', 'voided', 'unfulfilled'],
  ])('maps the status %s', (status, order, payment, fulfillment) => {
    expect(normalizeOrder({ ...documented, status }, 'USD')).toMatchObject({
      status: order,
      payment,
      fulfillment,
    });
  });

  it('changes its fingerprint only when something AXIS keeps has changed', () => {
    const { hash } = normalizeOrder(documented, 'USD');
    const later = { ...documented, date_modified_gmt: '2018-01-01T00:00:00', customer_note: 'x' };
    expect(normalizeOrder(later, 'USD').hash).toBe(hash);
    expect(normalizeOrder({ ...documented, status: 'completed' }, 'USD').hash).not.toBe(hash);
  });

  it.each([
    ['another currency', { currency: 'BDT' }, 'unsupported', /keeps its books in USD/],
    ['a status of a plugin', { status: 'shipped' }, 'unsupported', /status AXIS does not know/],
    ['a fee', { total: '31.35' }, 'unsupported', /do not add up/],
    ['no lines', { line_items: [] }, 'invalid', /line_items/],
    ['a broken amount', { shipping_total: '1e3' }, 'invalid', /cannot be read/],
    ['a negative amount', { total: '-1.00' }, 'invalid', /cannot be read/],
    ['a broken date', { date_modified_gmt: 'yesterday' }, 'invalid', /date_modified_gmt/],
  ])('refuses %s and says why', async (_, change, category, message) => {
    const result = await failure(() => normalizeOrder({ ...documented, ...change }, 'USD'));
    expect(result[0]).toBe(category);
    expect(result[1]).toMatch(message);
  });

  it('is what the simulator writes, too', () => {
    const at = new Date('2026-11-30T10:00:00Z');
    const payload = wooOrder({
      number: 5,
      status: 'completed',
      currency: 'BDT',
      createdAt: at,
      modifiedAt: at,
      customer: { name: 'Customer 001', email: 'customer-001@example.test' },
      lines: [{ sku: 'A', title: 'A', quantity: 3, lineMinor: 1000, discountMinor: 100 }],
      shippingMinor: 50,
      taxBasisPoints: 800,
    });
    // Three units for 10.00 have no exact price each. The line keeps the exact amount.
    expect(normalizeOrder(payload, 'BDT')).toMatchObject({
      lines: [{ unitPriceMinor: 333, lineMinor: 1000, discountMinor: 100 }],
      taxMinor: 72,
      totalMinor: 1022,
    });
  });
});

describe('a product', () => {
  const product = {
    id: 9,
    name: 'Mug',
    type: 'simple',
    status: 'publish',
    sku: 'MUG',
    price: '12.50',
    manage_stock: true,
    stock_quantity: 4,
    categories: [{ id: 1, name: 'Table' }],
  };
  it('brings its price and stock', () => {
    expect(normalizeProduct(product, 'USD')).toMatchObject({ priceMinor: 1250, stock: 4 });
    expect(normalizeProduct({ ...product, stock_quantity: -2 }, 'USD')?.stock).toBe(0);
  });
  it('has no stock of its own when the shop does not count it, or shares one count', () => {
    for (const manage_stock of [false, 'parent']) {
      expect(normalizeProduct({ ...product, manage_stock }, 'USD')?.stock).toBeNull();
    }
  });
  it.each([{ status: 'draft' }, { type: 'grouped' }, { sku: '' }])(
    'is left alone: %o',
    (change) => {
      expect(normalizeProduct({ ...product, ...change }, 'USD')).toBeNull();
    },
  );
});

describe('the signature', () => {
  const body = Buffer.from('{"id":1}');
  it('is HMAC-SHA256 of the exact bytes in base64', () => {
    // Calculated with: printf '{"id":1}' | openssl dgst -sha256 -hmac secret -binary | base64
    expect(sign(body, 'secret')).toBe('A971iWIMgT8Zj9A9eWfikrFj7wQ16/Qwcc4OlRl2PLc=');
    expect(signatureMatches(body, sign(body, 'secret'), 'secret')).toBe(true);
  });
  it('fails for another secret, other bytes, and nothing', () => {
    const right = sign(body, 'secret');
    expect(signatureMatches(body, right, 'other')).toBe(false);
    expect(signatureMatches(Buffer.from('{"id": 1}'), right, 'secret')).toBe(false);
    for (const wrong of [undefined, '', 'x', right.slice(1), right.toLowerCase(), `${right} `]) {
      expect(signatureMatches(body, wrong, 'secret')).toBe(false);
    }
  });
});

describe('addresses inside a network', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.20.0.1',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '255.255.255.255',
    '::1',
    '::',
    '::ffff:127.0.0.1',
    '::ffff:8.8.8.8',
    'fe80::1',
    'fd00::1',
    '64:ff9b::7f00:1',
    '2002:7f00:1::',
    '2001:db8::1',
    'not-an-address',
  ])('%s is not public', (address) => expect(isPublicAddress(address)).toBe(false));
  it.each(['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111'])('%s is public', (address) =>
    expect(isPublicAddress(address)).toBe(true),
  );
});

/** A server on this machine that answers like WooCommerce. Nothing else is contacted. */
describe('the read-only HTTP client', () => {
  const seen: { method: string; url: string; auth: string | undefined }[] = [];
  let answer: (request: http.IncomingMessage, response: http.ServerResponse) => void;
  const server = http.createServer((request, response) => {
    seen.push({
      method: request.method ?? '',
      url: request.url ?? '',
      auth: request.headers.authorization,
    });
    answer(request, response);
  });
  let connection: ShopConnection;
  beforeAll(async () => {
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    connection = {
      url: `http://localhost:${(server.address() as AddressInfo).port}`,
      key: 'ck_test',
      secret: 'cs_test',
      allowedHosts: [],
      localHosts: ['localhost'],
      timeout: 300,
      lookup: ((_host: string, _options: object, done: (...result: unknown[]) => void) =>
        done(null, [{ address: '127.0.0.1', family: 4 }])) as never,
    };
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });
  const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => {
    answer = (_request, response) => {
      response.writeHead(status, { 'Content-Type': 'application/json', ...headers });
      response.end(JSON.stringify(body));
    };
  };
  const read = () =>
    createReader(httpTransport(connection)).orders(new Date('2026-11-27T04:00:00Z'), 2);

  it('asks for exactly what the documentation offers, and only ever reads', async () => {
    json([documented]);
    const { orders, more } = await read();
    expect(orders).toEqual([documented]);
    expect(more).toBe(false);
    const last = seen.at(-1);
    const url = new URL(last?.url ?? '', 'http://localhost');
    expect(url.pathname).toBe('/wp-json/wc/v3/orders');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      modified_after: '2026-11-27T04:00:00',
      dates_are_gmt: 'true',
      orderby: 'modified',
      order: 'asc',
      status: 'any',
      per_page: '20',
      page: '2',
    });
    expect(last?.auth).toBe(`Basic ${Buffer.from('ck_test:cs_test').toString('base64')}`);
    expect(new Set(seen.map((request) => request.method))).toEqual(new Set(['GET']));
  });

  it('reads variations below their product', async () => {
    answer = (request, response) => {
      response.writeHead(200);
      const variations = request.url?.includes('/products/7/variations');
      response.end(
        JSON.stringify(
          variations
            ? [{ id: 8, sku: 'T-RED' }]
            : [
                { id: 6, type: 'simple' },
                { id: 7, type: 'variable', name: 'Shirt' },
              ],
        ),
      );
    };
    const products = await createReader(httpTransport(connection)).products();
    expect(products).toMatchObject([
      { id: 6 },
      { id: 8, sku: 'T-RED', type: 'variation', name: 'Shirt' },
    ]);
  });

  it.each([
    [401, 'credentials'],
    [403, 'credentials'],
    [404, 'invalid'],
    [429, 'rateLimited'],
    [500, 'unavailable'],
    [503, 'unavailable'],
  ])('sorts status %i as %s, without repeating the answer', async (status, category) => {
    json({ message: 'ck_test leaked <script>' }, status);
    const [kind, message] = await failure(read);
    expect(kind).toBe(category);
    expect(message).not.toMatch(/ck_test|cs_test|leaked|localhost|script/);
  });

  it('passes on how long the shop wants us to wait', async () => {
    json(null, 429, { 'Retry-After': '37' });
    await expect(read()).rejects.toMatchObject({ category: 'rateLimited', wait: 37_000 });
  });

  it('gives up on a shop that is slow, absent, or talks something else', async () => {
    answer = () => undefined;
    expect((await failure(read))[0]).toBe('timeout');
    answer = (_request, response) => response.end('<html>');
    expect((await failure(read))[0]).toBe('invalid');
    json({ not: 'a list' });
    expect((await failure(read))[0]).toBe('invalid');
    answer = (request) => request.socket.destroy();
    expect((await failure(read))[0]).toBe('unavailable');
  });

  it('follows no redirect', async () => {
    const before = seen.length;
    json(null, 302, { Location: 'http://169.254.169.254/latest/meta-data' });
    expect((await failure(read))[0]).toBe('invalid');
    expect(seen.length).toBe(before + 1);
  });

  it.each([
    ['a host nobody approved', { url: 'https://elsewhere.example.com' }],
    ['plain http', { url: 'http://shop.example.com' }],
    ['another protocol', { url: 'file:///etc/passwd' }],
    ['a login in the address', { url: 'https://me:pw@shop.example.com' }],
    ['another port', { url: 'https://shop.example.com:6379' }],
    ['a number in place of a name', { url: 'https://10.0.0.1', allowedHosts: ['10.0.0.1'] }],
    ['no address', { url: 'shop' }],
  ])('refuses %s before connecting', async (_, change) => {
    const outside = {
      ...connection,
      localHosts: [],
      allowedHosts: ['shop.example.com'],
      ...change,
    };
    expect((await failure(() => httpTransport(outside)))[0]).toBe('unsupported');
  });

  it('refuses an approved name that leads inside the network', async () => {
    const before = seen.length;
    const outside = {
      ...connection,
      url: 'https://shop.example.com',
      localHosts: [],
      allowedHosts: ['shop.example.com'],
    };
    const send = httpTransport(outside);
    expect(await failure(() => send('/orders', {}))).toEqual([
      'unsupported',
      'The shop name leads to a private address.',
    ]);
    expect(seen.length).toBe(before);
  });
});
