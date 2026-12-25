import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Cart, OrderDetail, Receipt as ReceiptView } from '@axis/contracts';
import {
  AuditLog,
  Customer,
  InventoryBalance,
  Movement,
  Order,
  Payment,
  Receipt,
  Reservation,
  Variant,
  WorkspaceModel,
} from '../src/db/models';
import { makeApp, openDemo, ORIGIN, signIn, useSeededDatabase } from './harness';

useSeededDatabase();
const { app, routes } = makeApp();
const W = '/workspaces/tarnwood';
const SHOP = '/public/stores/tarnwood-home';
const store = 'tarnwood-home';
type User = Awaited<ReturnType<typeof signIn>>;
type Items = { sku: string; quantity: number }[];

let owner: User;
let productNo = 0;
beforeAll(async () => {
  owner = await signIn(app, 'owner@example.test');
});
const anonymous = (path: string) => request(app).get(`/api/v1${path}`);

/** A new product with exactly this much stock, so tests do not depend on each other. */
async function stocked(quantity: number, priceMinor = 2400) {
  productNo += 1;
  const sku = `S-${productNo}`;
  const product = await owner
    .post(`${W}/products`)
    .send({
      store,
      title: `Shop product ${productNo}`,
      category: 'Test',
      variants: [{ sku, priceMinor }],
    })
    .expect(200);
  const variantId = product.body.variants[0].id as string;
  const locations = await owner.get(`${W}/locations`);
  const receive = { store, variantId, locationId: locations.body.items[0].id, quantity };
  if (quantity) {
    await owner
      .post(`${W}/inventory/receive`)
      .send({ ...receive, reason: 'Test stock' })
      .expect(200);
  }
  return { sku, variantId, productId: product.body.id as string };
}
let mug: Awaited<ReturnType<typeof stocked>>;
beforeEach(async () => {
  mug = await stocked(10);
});

const cartOf = async (items: Items, user = owner) => {
  const list = items.map(({ sku, quantity }) => `${sku}:${quantity}`).join(',');
  return (await user.get(`${SHOP}/cart?items=${list}`).expect(200)).body as Cart;
};
const buy = async (items: Items, extra: object = {}, user = owner, key: string = randomUUID()) =>
  user.post(`${SHOP}/checkout`, { 'Idempotency-Key': key }).send({
    items,
    expectedTotalMinor: (await cartOf(items, user)).totalMinor,
    payment: 'approve',
    ...extra,
  });
const receiptOf = async (token: string, user?: User) =>
  (
    await (
      user ? user.get(`/public/orders/${token}`) : anonymous(`/public/orders/${token}`)
    ).expect(200)
  ).body as ReceiptView;
/** Everything a checkout may write. */
const census = () =>
  Promise.all(
    [Order, Payment, Reservation, Movement, Receipt, Customer, AuditLog].map((model) =>
      (model as typeof Order).countDocuments({}),
    ),
  );
const stock = async (variantId: string) => {
  const row = await InventoryBalance.findOne({ variantId }).lean();
  return [row?.onHand ?? 0, row?.reserved ?? 0];
};

describe('the public shop', () => {
  it('needs no session and shows only what is sold', async () => {
    const catalog = (await anonymous(`${SHOP}/catalog`).expect(200)).body;
    expect(catalog.products.length).toBeGreaterThanOrEqual(26);
    expect(Object.keys(catalog.products[0]).sort()).toEqual([
      'category',
      'image',
      'maxPriceMinor',
      'minPriceMinor',
      'options',
      'slug',
      'stock',
      'title',
    ]);
    const archived = await stocked(5);
    await owner
      .post(`${W}/products/${archived.productId}/status`)
      .send({ version: 0, status: 'archived' })
      .expect(200);
    const after = (await anonymous(`${SHOP}/catalog`).expect(200)).body;
    expect(JSON.stringify(after)).not.toContain(`shop-product-${productNo}"`);
    await anonymous(`${SHOP}/products/shop-product-${productNo}`).expect(404);
  });

  it('gives pictures a description and never exact stock', async () => {
    const product = (await anonymous(`${SHOP}/products/stoneware-mug`).expect(200)).body;
    expect(product.variants[0]).toMatchObject({
      sku: 'MUG-SAND',
      label: 'Sand',
      priceMinor: 2400,
      image: { src: '/shop/mug-sand.webp', alt: 'Stoneware mug, Sand' },
    });
    expect(product.variants[0].maxQuantity).toBeLessThanOrEqual(10);
    expect(JSON.stringify(product)).not.toMatch(/onHand|reserved|[0-9a-f]{24}/);
  });

  it('has every picture it names, in three sizes', async () => {
    const pictures = (await Variant.distinct('image')).filter(Boolean);
    expect(pictures).toHaveLength(39);
    const files = pictures.flatMap((src) =>
      ['', '-m', '-s'].map((size) => String(src).replace('.webp', `${size}.webp`)),
    );
    expect(files.filter((file) => !existsSync(`apps/web/public${file}`))).toEqual([]);
  });

  it('exists only for stores that opened one', async () => {
    for (const slug of ['tarnwood-dhaka', 'northgate-supply', 'nope']) {
      await anonymous(`/public/stores/${slug}/catalog`).expect(404);
    }
  });

  it('keeps its routes apart from the merchant routes', () => {
    const shop = routes.filter((route) => route.path.startsWith('/public/'));
    expect(shop).toHaveLength(6);
    expect(new Set(shop.map((route) => route.access))).toEqual(new Set(['public', 'session']));
    expect(shop.filter((route) => route.method !== 'get').map((route) => route.access)).toEqual([
      'session',
      'session',
    ]);
  });
});

describe('the cart', () => {
  it('is priced by the server', async () => {
    // By hand: 2 × 24.00 = 48.00, shipping 6.00, 8% tax on 48.00 = 3.84.
    expect(await cartOf([{ sku: mug.sku, quantity: 2 }])).toMatchObject({
      merchandiseMinor: 4800,
      shippingMinor: 600,
      taxMinor: 384,
      totalMinor: 5784,
      ready: true,
    });
  });

  it('marks lines that cannot be bought instead of failing', async () => {
    const few = await stocked(3);
    const cart = await cartOf([
      { sku: few.sku, quantity: 4 },
      { sku: 'GONE-1', quantity: 1 },
      { sku: mug.sku, quantity: 1 },
    ]);
    expect(cart.lines.map((line) => [line.state, line.maxQuantity])).toEqual([
      ['short', 3],
      ['gone', 0],
      ['ok', 10],
    ]);
    expect(cart.ready).toBe(false);
  });

  it('refuses odd input', async () => {
    for (const items of ['', 'A', 'A:0', 'A:1.5', 'A:11', 'A:1,A:2', 'A:1e1x', '$ne:1']) {
      await anonymous(`${SHOP}/cart?items=${encodeURIComponent(items)}`).expect(400);
    }
    await anonymous(`${SHOP}/cart?items=A:1&total=1`).expect(400);
  });
});

describe('checkout', () => {
  it('creates one paid order, holds its stock and starts a customer history', async () => {
    const response = await buy([{ sku: mug.sku, quantity: 2 }]);
    expect(response.status).toBe(200);
    expect(Object.keys(response.body)).toEqual(['receiptToken', 'purchaseEvent']);
    const receipt = await receiptOf(response.body.receiptToken, owner);
    expect(receipt).toMatchObject({ payment: 'simulatedPaid', totalMinor: 5784, shipments: [] });
    expect(await stock(mug.variantId)).toEqual([10, 2]);

    const orderId = receipt.manage?.orderId as string;
    const order = (await owner.get(`${W}/orders/${orderId}`).expect(200)).body as OrderDetail;
    expect(order).toMatchObject({
      orderNo: receipt.orderNo,
      channel: 'Storefront',
      status: 'confirmed',
      paidMinor: 5784,
      actions: ['fulfill', 'cancel'],
    });
    expect(order.customer.name).toMatch(/^Shopper [0-9A-F]{6}$/);
    expect(new Set(order.timeline.map((entry) => entry.actor))).toEqual(new Set(['Storefront']));
    expect(await Payment.countDocuments({ orderId })).toBe(1);
    expect(await Reservation.countDocuments({ orderId })).toBe(1);

    // The merchant packs it, and the shopper and the customer page both see that.
    await owner
      .post(`${W}/orders/${orderId}/fulfill`)
      .send({ version: order.version, items: [{ variantId: mug.variantId, quantity: 2 }] })
      .expect(200);
    expect(await receiptOf(response.body.receiptToken)).toMatchObject({
      fulfillment: 'fulfilled',
      status: 'completed',
      items: [{ sent: 2 }],
      shipments: [{ trackingRef: expect.stringMatching(/^SIM-/) }],
    });
    expect(await stock(mug.variantId)).toEqual([8, 0]);
    const customer = await owner.get(`${W}/customers/${order.customer.id}`).expect(200);
    expect(customer.body.orders[0]).toMatchObject({ orderNo: order.orderNo, status: 'completed' });
    const books = await owner.get(`${W}/inventory/reconciliation?store=${store}`).expect(200);
    expect(books.body.mismatches).toEqual([]);
  });

  it('adds a second order to the same customer, even when both arrive at once', async () => {
    const visitor = await openDemo(app);
    const line = [{ sku: 'TRV-STD', quantity: 1 }];
    const answers = await Promise.all([buy(line, {}, visitor), buy(line, {}, visitor)]);
    expect(answers.map((answer) => answer.status)).toEqual([200, 200]);
    const found = await visitor.get(`${W}/customers?store=${store}&q=Shopper`).expect(200);
    expect(found.body.items).toMatchObject([{ orderCount: 2 }]);
  });

  it('answers a repeated request with the same order', async () => {
    const items = [{ sku: mug.sku, quantity: 1 }];
    const key = randomUUID();
    const answers = await Promise.all([1, 2, 3].map(() => buy(items, {}, owner, key)));
    const again = await buy(items, {}, owner, key);
    const tokens = new Set([...answers, again].map((answer) => answer.body.receiptToken));
    expect(tokens.size).toBe(1);
    expect(await stock(mug.variantId)).toEqual([10, 1]);
    expect(await Order.countDocuments({ 'items.sku': mug.sku })).toBe(1);

    const other = await buy([{ sku: mug.sku, quantity: 2 }], {}, owner, key);
    expect([other.status, other.body.error.code]).toEqual([409, 'KEY_REUSED']);
  });

  it.each([
    ['a lower total', { expectedTotalMinor: 1 }, 409, 'PRICES_CHANGED'],
    ['a price field', { unitPriceMinor: 1 }, 400, 'INVALID_REQUEST'],
    ['a price on a line', { items: [{ sku: 'MUG-SAND', quantity: 1, priceMinor: 1 }] }, 400, ''],
    ['a discount', { discountPercent: 90 }, 400, 'INVALID_REQUEST'],
    ['a customer', { customerId: '0'.repeat(24) }, 400, 'INVALID_REQUEST'],
    ['a negative quantity', { items: [{ sku: 'MUG-SAND', quantity: -1 }] }, 400, ''],
    ['too many of one product', { items: [{ sku: 'MUG-SAND', quantity: 11 }] }, 400, ''],
    ['an unknown product', { items: [{ sku: 'NOPE', quantity: 1 }] }, 404, 'NOT_FOUND'],
    ['a declined payment', { payment: 'decline' }, 402, 'PAYMENT_DECLINED'],
  ])('refuses %s and leaves nothing behind', async (_name, extra, status, code) => {
    const before = await census();
    const response = await buy([{ sku: mug.sku, quantity: 1 }], extra);
    expect(response.status).toBe(status);
    if (code) expect(response.body.error.code).toBe(code);
    expect(await census()).toEqual(before);
    expect(await stock(mug.variantId)).toEqual([10, 0]);
  });

  it('refuses the old total after the merchant changed a price', async () => {
    const items = [{ sku: mug.sku, quantity: 1 }];
    const { totalMinor } = await cartOf(items);
    await owner
      .patch(`${W}/variants/${mug.variantId}`)
      .send({ version: 0, label: null, priceMinor: 9900, status: 'active' })
      .expect(200);
    const response = await buy(items, { expectedTotalMinor: totalMinor });
    expect(response.body.error.code).toBe('PRICES_CHANGED');
    await Variant.updateOne({ _id: mug.variantId }, { status: 'archived' });
    const archived = await buy(items, { expectedTotalMinor: totalMinor });
    expect(archived.body.error.code).toBe('ARCHIVED');
  });

  it('rolls back every line when one is out of stock', async () => {
    const few = await stocked(1);
    const before = await census();
    const response = await buy([
      { sku: mug.sku, quantity: 1 },
      { sku: few.sku, quantity: 2 },
    ]);
    expect([response.status, response.body.error.code]).toEqual([409, 'INSUFFICIENT_STOCK']);
    expect(response.body.error.fieldErrors[0].path).toBe('items.1');
    expect(await census()).toEqual(before);
    expect(await stock(mug.variantId)).toEqual([10, 0]);
  });

  it('never sells the last units twice', async () => {
    const few = await stocked(3);
    const answers = await Promise.all(
      Array.from({ length: 8 }, () => buy([{ sku: few.sku, quantity: 1 }])),
    );
    const sold = answers.filter((answer) => answer.status === 200);
    expect(sold).toHaveLength(3);
    for (const answer of answers) {
      if (answer.status !== 200) expect(answer.body.error.code).toBe('INSUFFICIENT_STOCK');
    }
    expect(await stock(few.variantId)).toEqual([3, 3]);
  });

  it('needs a session, its token and a key', async () => {
    const body = {
      items: [{ sku: mug.sku, quantity: 1 }],
      expectedTotalMinor: 0,
      payment: 'approve',
    };
    await request(app).post(`/api/v1${SHOP}/checkout`).set('Origin', ORIGIN).send(body).expect(401);
    await owner.post(`${SHOP}/checkout`, { 'X-CSRF-Token': 'x' }).send(body).expect(403);
    const keyless = await owner.post(`${SHOP}/checkout`, { 'Idempotency-Key': '' }).send(body);
    expect(keyless.body.error.code).toBe('KEY_REQUIRED');
  });

  it('is limited per address', async () => {
    const limited = makeApp({}, { checkoutLimit: 1 }).app;
    const user = await signIn(limited, 'owner@example.test');
    await user.post(`${SHOP}/checkout`).send({}).expect(400);
    await user.post(`${SHOP}/checkout`).send({}).expect(429);
  });
});

describe('who an order belongs to', () => {
  it('stays inside the private copy of a demo visitor', async () => {
    const visitor = await openDemo(app);
    const line = [{ sku: 'BRD-STD', quantity: 1 }];
    const original = await WorkspaceModel.findOne({ slug: 'tarnwood', demoCopy: false }).orFail();
    const before = await Order.countDocuments({ workspaceId: original._id });
    const { receiptToken } = (await buy(line, {}, visitor)).body;
    expect(await Order.countDocuments({ workspaceId: original._id })).toBe(before);
    const { orderNo, manage } = await receiptOf(receiptToken, visitor);
    const list = await visitor.get(`${W}/orders?store=${store}&q=${orderNo}`).expect(200);
    expect(list.body.items[0].id).toBe(manage?.orderId);
    const others = await owner.get(`${W}/orders/${manage?.orderId}`);
    expect(others.status).toBe(404);
  });

  it('is never the shared showcase', async () => {
    const readOnly = makeApp({ DEMO_MAX_COPIES: '0' }).app;
    const shared = await openDemo(readOnly);
    const refused = await buy([{ sku: 'BRD-STD', quantity: 1 }], {}, shared);
    expect([refused.status, refused.body.error.code]).toEqual([403, 'DEMO_COPY_NEEDED']);
    // Somebody with an account elsewhere can look around, but not order.
    const northgate = await signIn(app, 'owner@northgate.example.test');
    const other = await buy([{ sku: 'BRD-STD', quantity: 1 }], {}, northgate);
    expect(other.body.error.code).toBe('DEMO_COPY_NEEDED');
  });
});

describe('the receipt', () => {
  it('opens only with its token and tells strangers nothing about the workspace', async () => {
    const { receiptToken } = (await buy([{ sku: mug.sku, quantity: 1 }])).body;
    expect(receiptToken).toMatch(/^[\w-]{43}$/);
    const seen = await receiptOf(receiptToken);
    expect(seen.manage).toBeNull();
    expect(JSON.stringify(seen)).not.toMatch(/Shopper|example\.test|[0-9a-f]{24}/);
    expect(await Receipt.countDocuments({ tokenHash: receiptToken })).toBe(0);

    const mine = await receiptOf(receiptToken, owner);
    for (const wrong of [
      mine.orderNo,
      mine.manage?.orderId,
      `${receiptToken.slice(0, -1)}${receiptToken.endsWith('A') ? 'B' : 'A'}`,
    ]) {
      await anonymous(`/public/orders/${wrong}`).expect(404);
    }
  });

  it('ends together with its demo copy', async () => {
    const visitor = await openDemo(app);
    const { receiptToken } = (await buy([{ sku: 'BRD-STD', quantity: 1 }], {}, visitor)).body;
    await receiptOf(receiptToken);
    await visitor.post('/auth/logout').expect(204);
    await anonymous(`/public/orders/${receiptToken}`).expect(404);
  });
});
