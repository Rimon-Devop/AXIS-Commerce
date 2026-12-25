import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { OrderDetail } from '@axis/contracts';
import {
  AuditLog,
  Command,
  Fulfillment,
  InventoryBalance,
  Movement,
  Order,
  Payment,
  Reservation,
} from '../src/db/models';
import { makeApp, signIn, useSeededDatabase } from './harness';

useSeededDatabase();
const { app } = makeApp();
const W = '/workspaces/tarnwood';
const store = 'tarnwood-home';
type User = Awaited<ReturnType<typeof signIn>>;

let owner: User;
let customerId: string;
let mug: { id: string; price: number };
let bowl: { id: string; price: number };
let productNo = 0;

beforeAll(async () => {
  owner = await signIn(app, 'owner@example.test');
  const customers = await owner.get(`${W}/customer-options?store=${store}`).expect(200);
  customerId = customers.body.items[0].id;
});

/** A new product with exactly this much stock, so tests do not depend on each other. */
async function stocked(quantity: number, price = 2400) {
  productNo += 1;
  const product = await owner
    .post(`${W}/products`)
    .send({
      store,
      title: `Test product ${productNo}`,
      category: 'Test',
      variants: [{ sku: `T-${productNo}`, priceMinor: price }],
    })
    .expect(200);
  const id = product.body.variants[0].id as string;
  const locations = await owner.get(`${W}/locations`);
  const locationId = locations.body.items[0].id;
  if (quantity) {
    await owner
      .post(`${W}/inventory/receive`)
      .send({ store, variantId: id, locationId, quantity, reason: 'Test stock' })
      .expect(200);
  }
  return { id, price };
}
beforeEach(async () => {
  mug = await stocked(10);
  bowl = await stocked(10, 1600);
});

const basket = (...lines: [{ id: string }, number][]) => ({
  store,
  customerId,
  confirm: true,
  items: lines.map(([variant, quantity]) => ({ variantId: variant.id, quantity })),
});
const place = async (...lines: [{ id: string }, number][]) =>
  (
    await owner
      .post(`${W}/orders`)
      .send(basket(...lines))
      .expect(200)
  ).body as OrderDetail;
const act = (order: OrderDetail, action: string, body: object = {}) =>
  owner.post(`${W}/orders/${order.id}/${action}`).send({ version: order.version, ...body });
const paid = async (...lines: [{ id: string }, number][]) =>
  (await act(await place(...lines), 'payment').expect(200)).body as OrderDetail;
const send = (order: OrderDetail, ...lines: [{ id: string }, number][]) =>
  act(order, 'fulfill', { items: basket(...lines).items });
const stock = async (variant: { id: string }) => {
  const row = await InventoryBalance.findOne({ variantId: variant.id }).lean();
  return [row?.onHand ?? 0, row?.reserved ?? 0];
};
const ledgerIsClean = async () => {
  const result = await owner.get(`${W}/inventory/reconciliation?store=${store}`).expect(200);
  expect(result.body.mismatches).toEqual([]);
};

describe('placing an order', () => {
  it('prices from the catalogue, holds stock and records everything once', async () => {
    const response = await owner
      .post(`${W}/orders`)
      .send({ ...basket([mug, 2], [bowl, 3]), discountPercent: 10 })
      .expect(200);
    const order = response.body as OrderDetail;
    // Worked out by hand in packages/commerce-domain/test/orders.test.ts.
    expect(order).toMatchObject({
      status: 'confirmed',
      payment: 'unpaid',
      fulfillment: 'unfulfilled',
      merchandiseMinor: 9600,
      discountMinor: 960,
      shippingMinor: 600,
      taxMinor: 691,
      totalMinor: 9931,
      channel: 'Manual orders',
      actions: ['pay', 'cancel'],
    });
    expect(order.orderNo).toMatch(/^AX-\d+$/);
    expect(order.items.map((i) => i.location)).toEqual(['Main warehouse', 'Main warehouse']);
    expect(await stock(mug)).toEqual([10, 2]);
    expect(await stock(bowl)).toEqual([10, 3]);
    const moves = await Movement.find({ orderId: order.id }).lean();
    expect(moves.map((m) => [m.type, m.reservedChange, m.onHandChange]).sort()).toEqual([
      ['reserved', 2, 0],
      ['reserved', 3, 0],
    ]);
    expect(order.timeline.map((t) => [t.summary, t.actor])).toEqual([
      ['Order placed and stock reserved', 'Olive Marsh'],
    ]);
  });

  it('refuses prices or totals sent by the client', async () => {
    const order = basket([mug, 1]);
    await owner
      .post(`${W}/orders`)
      .send({ ...order, totalMinor: 1 })
      .expect(400);
    const items = [{ ...order.items[0], unitPriceMinor: 1 }];
    await owner
      .post(`${W}/orders`)
      .send({ ...order, items })
      .expect(400);
  });

  it('places nothing when one line is short', async () => {
    const orders = await Order.countDocuments();
    const refused = await owner
      .post(`${W}/orders`)
      .send(basket([bowl, 1], [mug, 11]))
      .expect(409);
    expect(refused.body.error).toMatchObject({
      code: 'INSUFFICIENT_STOCK',
      fieldErrors: [{ path: 'items.1' }],
    });
    expect(refused.body.error.message).toContain('Only 10 units of Test product');
    expect(await Order.countDocuments()).toBe(orders);
    expect(await stock(bowl)).toEqual([10, 0]);
    expect(await Movement.countDocuments({ variantId: bowl.id })).toBe(1);
  });

  it('sells the last unit once when many people order it together', async () => {
    const last = await stocked(1);
    const attempts = await Promise.all(
      Array.from({ length: 12 }, () => owner.post(`${W}/orders`).send(basket([last, 1]))),
    );
    const codes = attempts.map((r) => (r.status === 200 ? 'placed' : r.body.error.code)).sort();
    expect(codes).toEqual([...Array<string>(11).fill('INSUFFICIENT_STOCK'), 'placed']);
    expect(await stock(last)).toEqual([1, 1]);
    expect(await Order.countDocuments({ 'items.variantId': last.id })).toBe(1);
    expect(await Reservation.countDocuments({ variantId: last.id })).toBe(1);
    await ledgerIsClean();
  });

  it('gives simultaneous orders different numbers', async () => {
    const orders = await Promise.all(Array.from({ length: 6 }, () => place([mug, 1])));
    expect(new Set(orders.map((order) => order.orderNo)).size).toBe(6);
    expect(await stock(mug)).toEqual([10, 6]);
  });

  it('cannot sell archived products', async () => {
    const product = await owner.get(`${W}/products?store=${store}&q=T-${productNo}`);
    const { id } = product.body.items[0];
    await owner
      .post(`${W}/products/${id}/status`)
      .send({ version: 0, status: 'archived' })
      .expect(200);
    const refused = await owner
      .post(`${W}/orders`)
      .send(basket([bowl, 1]))
      .expect(409);
    expect(refused.body.error.code).toBe('ARCHIVED');
  });

  it('checks quantities, duplicates and empty baskets', async () => {
    for (const items of [
      [],
      [{ variantId: mug.id, quantity: 0 }],
      [{ variantId: mug.id, quantity: -1 }],
      [{ variantId: mug.id, quantity: 1.5 }],
      [
        { variantId: mug.id, quantity: 1 },
        { variantId: mug.id, quantity: 1 },
      ],
      [{ variantId: { $ne: null }, quantity: 1 }],
    ]) {
      await owner
        .post(`${W}/orders`)
        .send({ ...basket([mug, 1]), items })
        .expect(400);
    }
  });
});

describe('repeated requests', () => {
  it('does the work once when the same request arrives many times together', async () => {
    const key = { 'Idempotency-Key': randomUUID() };
    const body = basket([mug, 2]);
    const results = await Promise.all(
      Array.from({ length: 8 }, () => owner.post(`${W}/orders`, key).send(body).expect(200)),
    );
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
    expect(await stock(mug)).toEqual([10, 2]);
    expect(await Command.countDocuments({ key: key['Idempotency-Key'] })).toBe(1);
  });

  it('refuses a key that was used for something else or by someone else', async () => {
    const key = { 'Idempotency-Key': randomUUID() };
    await owner
      .post(`${W}/orders`, key)
      .send(basket([mug, 2]))
      .expect(200);
    const changed = await owner
      .post(`${W}/orders`, key)
      .send(basket([mug, 3]))
      .expect(409);
    expect(changed.body.error.code).toBe('KEY_REUSED');
    const colleague = await signIn(app, 'operations@example.test');
    await colleague
      .post(`${W}/orders`, key)
      .send(basket([mug, 2]))
      .expect(409);
    expect(await stock(mug)).toEqual([10, 2]);
  });

  it('can retry the same key after a refusal, because nothing was stored', async () => {
    const key = { 'Idempotency-Key': randomUUID() };
    const rare = await stocked(0);
    await owner
      .post(`${W}/orders`, key)
      .send(basket([rare, 1]))
      .expect(409);
    expect(await Command.countDocuments({ key: key['Idempotency-Key'] })).toBe(0);
  });

  it('needs a key', async () => {
    const response = await owner
      .post(`${W}/orders`, { 'Idempotency-Key': 'short' })
      .send(basket([mug, 1]))
      .expect(400);
    expect(response.body.error.code).toBe('KEY_REQUIRED');
  });

  it('sends a parcel once when the button is pressed twice', async () => {
    const order = await paid([mug, 2]);
    const key = { 'Idempotency-Key': randomUUID() };
    const body = { version: order.version, items: [{ variantId: mug.id, quantity: 1 }] };
    const path = `${W}/orders/${order.id}/fulfill`;
    await Promise.all([1, 2, 3].map(() => owner.post(path, key).send(body).expect(200)));
    expect(await stock(mug)).toEqual([9, 1]);
    expect(await Fulfillment.countDocuments({ orderId: order.id })).toBe(1);
  });
});

describe('drafts', () => {
  const draft = async (quantity: number) =>
    (
      await owner
        .post(`${W}/orders`)
        .send({ ...basket([mug, quantity]), confirm: false })
        .expect(200)
    ).body as OrderDetail;

  it('hold no stock until they are placed', async () => {
    const order = await draft(4);
    expect(order).toMatchObject({ status: 'draft', actions: ['edit', 'confirm', 'cancel'] });
    expect(await stock(mug)).toEqual([10, 0]);
    const edited = await owner
      .patch(`${W}/orders/${order.id}`)
      .send({ version: 0, customerId, items: basket([bowl, 2]).items, discountPercent: 0 })
      .expect(200);
    expect(edited.body).toMatchObject({ version: 1, merchandiseMinor: 3200 });
    const placed = await act(edited.body, 'confirm').expect(200);
    expect(placed.body.status).toBe('confirmed');
    expect(await stock(bowl)).toEqual([10, 2]);
    expect(await stock(mug)).toEqual([10, 0]);
  });

  it('stay drafts when stock is short', async () => {
    const order = await draft(11);
    await act(order, 'confirm').expect(409);
    const after = await owner.get(`${W}/orders/${order.id}`);
    expect(after.body).toMatchObject({ status: 'draft', version: 0 });
  });

  it('are not placed at a price nobody has seen', async () => {
    const order = await draft(1);
    const variant = `${W}/variants/${mug.id}`;
    await owner
      .patch(variant)
      .send({ version: 0, label: null, priceMinor: 2500, status: 'active' })
      .expect(200);
    const refused = await act(order, 'confirm').expect(409);
    expect(refused.body.error.code).toBe('PRICES_CHANGED');
  });

  it('can be discarded, and only once', async () => {
    const order = await draft(1);
    const cancelled = await act(order, 'cancel', { reason: 'Not needed' }).expect(200);
    expect(cancelled.body).toMatchObject({ status: 'cancelled', payment: 'voided', actions: [] });
    const again = await act(cancelled.body, 'cancel', { reason: 'Again' }).expect(409);
    expect(again.body.error.code).toBe('INVALID_TRANSITION');
  });
});

describe('payment and shipping', () => {
  it('sends an order in two parcels and completes it', async () => {
    const placed = await place([mug, 3], [bowl, 1]);
    const early = await send(placed, [mug, 1]).expect(409);
    expect(early.body.error.code).toBe('PAYMENT_REQUIRED');

    const order = (await act(placed, 'payment').expect(200)).body as OrderDetail;
    expect(order).toMatchObject({ payment: 'simulatedPaid', paidMinor: order.totalMinor });
    const first = (await send(order, [mug, 2]).expect(200)).body as OrderDetail;
    expect(first).toMatchObject({ status: 'confirmed', fulfillment: 'partiallyFulfilled' });
    expect(first.items.map((i) => i.remaining)).toEqual([1, 1]);
    expect(await stock(mug)).toEqual([8, 1]);

    const tooMany = await send(first, [mug, 2]).expect(409);
    expect(tooMany.body.error.code).toBe('TOO_MANY');
    const done = (await send(first, [mug, 1], [bowl, 1]).expect(200)).body as OrderDetail;
    expect(done).toMatchObject({ status: 'completed', fulfillment: 'fulfilled', actions: [] });
    expect(done.shipments).toHaveLength(2);
    expect(done.shipments[0]?.trackingRef).toMatch(/^SIM-/);
    expect(await stock(mug)).toEqual([7, 0]);
    expect(await stock(bowl)).toEqual([9, 0]);
    await send(done, [mug, 1]).expect(409);
    await act(done, 'payment').expect(409);
    await act(done, 'cancel', { reason: 'Too late' }).expect(409);
    await ledgerIsClean();
  });

  it('refuses a product that is not in the order', async () => {
    await send(await paid([mug, 1]), [bowl, 1]).expect(404);
  });

  it('refuses an outdated version and changes nothing', async () => {
    const order = await place([mug, 1]);
    await act(order, 'payment').expect(200);
    const late = await act(order, 'cancel', { reason: 'Late' }).expect(409);
    expect(late.body.error.code).toBe('CHANGED_ELSEWHERE');
    expect(await stock(mug)).toEqual([10, 1]);
  });

  it('lets one of two opposite actions win', async () => {
    const order = await paid([mug, 2]);
    const results = await Promise.all([
      send(order, [mug, 2]),
      act(order, 'cancel', { reason: 'Changed mind' }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const [onHand, reserved] = await stock(mug);
    expect(reserved).toBe(0);
    expect(onHand).toBe(results[0].status === 200 ? 8 : 10);
    await ledgerIsClean();
  });
});

describe('cancelling', () => {
  it('releases the stock and voids the simulated payment', async () => {
    const order = await paid([mug, 4]);
    const cancelled = await act(order, 'cancel', { reason: 'Customer asked' }).expect(200);
    expect(cancelled.body).toMatchObject({ status: 'cancelled', payment: 'voided', paidMinor: 0 });
    expect(cancelled.body.timeline[0].summary).toBe('Order cancelled: Customer asked');
    expect(await stock(mug)).toEqual([10, 0]);
    expect((await Payment.findOne({ orderId: order.id }))?.state).toBe('voided');
    await ledgerIsClean();
  });

  it('after a parcel left, closes only what is open', async () => {
    const order = await paid([mug, 3], [bowl, 2]);
    const partly = (await send(order, [mug, 1]).expect(200)).body as OrderDetail;
    const closed = (await act(partly, 'cancel', { reason: 'Rest not needed' }).expect(200))
      .body as OrderDetail;
    expect(closed).toMatchObject({
      status: 'completed',
      payment: 'simulatedPaid',
      fulfillment: 'fulfilled',
      merchandiseMinor: 2400,
      taxMinor: 192,
      totalMinor: 3192,
      paidMinor: order.totalMinor,
    });
    expect(closed.items.map((i) => [i.quantity, i.fulfilled, i.cancelled, i.remaining])).toEqual([
      [3, 1, 2, 0],
      [2, 0, 2, 0],
    ]);
    expect(await stock(mug)).toEqual([9, 0]);
    expect(await stock(bowl)).toEqual([10, 0]);
    await ledgerIsClean();
  });

  it('needs a reason', async () => {
    await act(await place([mug, 1]), 'cancel', { reason: '  ' }).expect(400);
  });
});

describe('imported orders', () => {
  it('cannot be changed, but take internal notes', async () => {
    const list = await owner.get(`${W}/orders?store=tarnwood-dhaka&limit=1`).expect(200);
    const order = (await owner.get(`${W}/orders/${list.body.items[0].id}`)).body as OrderDetail;
    expect(order).toMatchObject({ store: { type: 'imported' }, actions: [] });
    expect(order.externalId).toBeTruthy();
    const refused = await act(order, 'cancel', { reason: 'Test' }).expect(409);
    expect(refused.body.error.code).toBe('SOURCE_OWNED');
    await act(order, 'payment').expect(409);
    await owner
      .post(`${W}/orders`)
      .send({ ...basket([mug, 1]), store: 'tarnwood-dhaka' })
      .expect(409);
    const support = await signIn(app, 'support@example.test');
    const noted = await support
      .post(`${W}/orders/${order.id}/notes`)
      .send({ body: '<b>Called</b> the customer' })
      .expect(200);
    expect(noted.body.notes[0]).toMatchObject({
      body: '<b>Called</b> the customer',
      author: 'Suri Vale',
    });
    expect((await Order.findById(order.id))?.version).toBe(0);
  });
});

describe('order list', () => {
  const list = (query: string) => owner.get(`${W}/orders?store=${store}&${query}`);

  it('counts each queue and lists the same orders', async () => {
    const queues = (await owner.get(`${W}/orders/queues?store=${store}`).expect(200)).body;
    for (const queue of ['open', 'ready', 'late', 'unpaid', 'draft']) {
      const page = await list(`queue=${queue}&limit=100`).expect(200);
      expect([queue, page.body.total, page.body.items.length]).toEqual([
        queue,
        queues[queue],
        Math.min(100, queues[queue]),
      ]);
    }
    expect((await list('')).body.total).toBe(queues.all);
  });

  it('combines filters with a queue instead of replacing it', async () => {
    const all = (await list('queue=late&limit=100')).body.items as { placedAt: string }[];
    const some = (await list('queue=late&to=2026-12-31&limit=100')).body.items;
    expect(some).toEqual(all);
    expect((await list('queue=open&fulfillment=fulfilled')).body.total).toBe(0);
    expect((await list('queue=unpaid&payment=simulatedPaid')).body.total).toBe(0);
  });

  it('pages through every match once, newest first', async () => {
    const seen: { id: string; placedAt: string }[] = [];
    let cursor = '';
    do {
      const page = (await list(`limit=40&from=2026-11-01&to=2026-11-30&cursor=${cursor}`)).body;
      seen.push(...page.items);
      cursor = page.nextCursor ?? '';
    } while (cursor);
    const first = (await list('limit=1&from=2026-11-01&to=2026-11-30')).body;
    expect(new Set(seen.map((o) => o.id)).size).toBe(first.total);
    const times = seen.map((o) => o.placedAt);
    expect(times).toEqual([...times].sort().reverse());
  });

  it('finds an order by number, customer or SKU, and treats symbols as text', async () => {
    expect((await list('q=ax-1005')).body.items[0].orderNo).toBe('AX-1005');
    const byName = (await list('q=customer 012&limit=100')).body.items;
    expect(new Set(byName.map((o: { customer: string }) => o.customer))).toEqual(
      new Set(['Customer 012']),
    );
    expect((await list('q=mug-sand')).body.total).toBeGreaterThan(0);
    for (const q of ['.*', '(', '$where', '[']) {
      expect((await list(`q=${encodeURIComponent(q)}`).expect(200)).body.total).toBe(0);
    }
    await list('q[$ne]=x').expect(400);
  });
});

it('writes an audit entry for each change with the person and request', async () => {
  const order = await paid([mug, 1]);
  await send(order, [mug, 1]).expect(200);
  const entries = await AuditLog.find({ resourceId: order.id }).sort({ _id: 1 }).lean();
  expect(entries.map((e) => e.action)).toEqual([
    'order.confirmed',
    'order.paid',
    'order.fulfilled',
  ]);
  expect(entries.every((e) => e.requestId && e.actorName === 'Olive Marsh')).toBe(true);
});
