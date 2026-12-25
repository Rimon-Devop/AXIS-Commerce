import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { OrderDetail, ReturnDetail, Returns, SalesSummary } from '@axis/contracts';
import expected from '../../../tests/fixtures/expected-totals.json';
import {
  AuditLog,
  InventoryBalance,
  Location,
  Movement,
  Order,
  Payment,
  ReturnModel,
} from '../src/db/models';
import { makeApp, signIn, useSeededDatabase } from './harness';

useSeededDatabase();
const { app } = makeApp();
const W = '/workspaces/tarnwood';
const store = 'tarnwood-home';
type User = Awaited<ReturnType<typeof signIn>>;

let owner: User;
let operations: User;
let support: User;
let stockkeeper: User;
let customerId: string;
let locationId: string;
let mug: string;
let bowl: string;
let productNo = 0;

beforeAll(async () => {
  [owner, operations, support, stockkeeper] = (await Promise.all(
    ['owner', 'operations', 'support', 'inventory'].map((name) =>
      signIn(app, `${name}@example.test`),
    ),
  )) as [User, User, User, User];
  const customers = await owner.get(`${W}/customer-options?store=${store}`).expect(200);
  customerId = customers.body.items[0].id;
  const locations = await owner.get(`${W}/locations`).expect(200);
  locationId = locations.body.items[0].id;
});

/** Ten pieces of a new product, so tests do not depend on each other. */
async function stocked(priceMinor: number) {
  productNo += 1;
  const product = await owner
    .post(`${W}/products`)
    .send({
      store,
      title: `Return product ${productNo}`,
      category: 'Test',
      variants: [{ sku: `R-${productNo}`, priceMinor }],
    })
    .expect(200);
  const id = product.body.variants[0].id as string;
  await owner
    .post(`${W}/inventory/receive`)
    .send({ store, variantId: id, locationId, quantity: 10, reason: 'Test stock' })
    .expect(200);
  return id;
}
beforeEach(async () => {
  mug = await stocked(2400);
  bowl = await stocked(1600);
});

type Lines = [variantId: string, quantity: number][];
const items = (lines: Lines) => lines.map(([variantId, quantity]) => ({ variantId, quantity }));

/** Placed, paid and sent, with 10% off. */
async function sent(...lines: Lines): Promise<OrderDetail> {
  const placed = await owner
    .post(`${W}/orders`)
    .send({ store, customerId, confirm: true, discountPercent: 10, items: items(lines) })
    .expect(200);
  const url = `${W}/orders/${placed.body.id}`;
  const paid = await owner.post(`${url}/payment`).send({ version: placed.body.version });
  const done = await owner
    .post(`${url}/fulfill`)
    .send({ version: paid.body.version, items: items(lines) })
    .expect(200);
  return done.body as OrderDetail;
}
const orderNow = async (order: { id: string }) =>
  (await owner.get(`${W}/orders/${order.id}`).expect(200)).body as OrderDetail;
const ask = (user: User, order: OrderDetail, lines: Lines, more: object = {}) =>
  user
    .post(`${W}/orders/${order.id}/returns`)
    .send({ version: order.version, items: items(lines), reason: 'changedMind', ...more });
const act = (user: User, entry: ReturnDetail, action: string, body: object = {}) =>
  user.post(`${W}/returns/${entry.id}/${action}`).send({ version: entry.version, ...body });
const back = (...lines: Lines) => ({
  locationId,
  items: lines.map(([variantId, restocked]) => ({ variantId, restocked })),
});

/** From the request to goods that have arrived. */
async function arrived(order: OrderDetail, lines: Lines, good = lines) {
  const asked = await ask(owner, order, lines).expect(200);
  const approved = await act(owner, asked.body, 'approve').expect(200);
  return (await act(owner, approved.body, 'receive', back(...good)).expect(200))
    .body as ReturnDetail;
}
const refund = (entry: ReturnDetail, user = owner) =>
  act(user, entry, 'complete', { refundMinor: entry.refundMinor });
const onHand = async (variantId: string) =>
  (await InventoryBalance.findOne({ variantId, locationId }).lean())?.onHand;
const sales = async () =>
  (await owner.get(`${W}/sales/summary?store=${store}&from=2026-11-01&to=2026-11-30`).expect(200))
    .body as SalesSummary;
const ledgerIsClean = async () => {
  const result = await owner.get(`${W}/inventory/reconciliation?store=${store}`).expect(200);
  expect(result.body.mismatches).toEqual([]);
};

it('matches the returns of the seed counted in Python', async () => {
  const list = await owner.get(`${W}/returns?store=${store}`).expect(200);
  expect(list.body.counts).toEqual(expected.stores[store].returns);
  expect(list.body.total).toBe(7);
  const one = await owner.get(`${W}/returns?store=${store}&status=rejected`).expect(200);
  expect(one.body.items).toHaveLength(1);
  expect(one.body.items[0].refundMinor).toBe(0);
});

describe('the whole way', () => {
  it('is walked by different roles and changes stock, refund and sales once', async () => {
    const before = await sales();
    const order = await sent([mug, 3], [bowl, 1]);
    expect(order).toMatchObject({ canReturn: true, totalMinor: 9154, refundedMinor: 0 });
    expect(await onHand(mug)).toBe(7);

    const asked = await ask(support, order, [[mug, 2]], { note: '  Wrong colour ' }).expect(200);
    const requested = asked.body as ReturnDetail;
    // 2 of 3 mugs: 72.00 minus 10% is 64.80, two thirds are 43.20. Tax 6.34 of 79.20 gives 3.46.
    expect(requested).toMatchObject({
      returnNo: `${order.orderNo}-R1`,
      status: 'requested',
      mode: 'simulated',
      note: 'Wrong colour',
      units: 2,
      goodsMinor: 4320,
      taxMinor: 346,
      refundMinor: 4666,
      actions: [],
    });

    const approved = (await act(operations, requested, 'approve').expect(200)).body;
    expect(approved.actions).toEqual(['receive', 'reject']);
    const received = (await act(stockkeeper, approved, 'receive', back([mug, 1])).expect(200)).body;
    expect(received).toMatchObject({ status: 'received', location: 'Main warehouse' });
    expect(received.items[0]).toMatchObject({ quantity: 2, restocked: 1, damaged: 1 });
    // One went back to stock, the damaged one did not. No money yet.
    expect(await onHand(mug)).toBe(8);
    expect(await orderNow(order)).toMatchObject({ payment: 'simulatedPaid', refundedMinor: 0 });

    const done = (await refund(received, operations).expect(200)).body as ReturnDetail;
    expect(done).toMatchObject({ status: 'completed', refundMinor: 4666, actions: [] });
    expect(done.timeline.map((row) => row.summary)).toEqual([
      'Simulated refund of $46.66 recorded. No money moved',
      'Goods received: 1 unit back in stock at Main warehouse, 1 unit damaged',
      'Return approved',
      'Return of 2 units requested',
    ]);
    const after = await orderNow(order);
    expect(after).toMatchObject({
      payment: 'simulatedPartRefund',
      status: 'completed',
      totalMinor: 9154,
      paidMinor: 9154,
      refundedMinor: 4666,
      canReturn: true,
    });
    expect(after.items.map((item) => [item.returned, item.returnable])).toEqual([
      [2, 1],
      [0, 1],
    ]);
    expect(after.timeline[0]?.summary).toContain(`${order.orderNo}-R1: Simulated refund`);

    const now = await sales();
    expect(now.current.returnedMinor - before.current.returnedMinor).toBe(4320);
    // 79.20 sold, 43.20 back. The order and its four units still count.
    expect(now.current.netMinor - before.current.netMinor).toBe(3600);
    expect(now.current.orderCount - before.current.orderCount).toBe(1);
    expect(now.current.units - before.current.units).toBe(4);
    const { grossMinor, discountMinor, returnedMinor, netMinor } = now.current;
    expect(grossMinor - discountMinor - returnedMinor).toBe(netMinor);

    const move = await Movement.findOne({ orderId: order.id, type: 'returned' }).lean();
    expect(move).toMatchObject({ onHandChange: 1, reservedChange: 0, actorName: 'Ines Ford' });
    await ledgerIsClean();
  });

  it('gives back exactly what was paid for the goods in several returns', async () => {
    let order = await sent([mug, 3], [bowl, 2]);
    let total = 0;
    for (const lines of [
      [[mug, 1]],
      [
        [mug, 1],
        [bowl, 1],
      ],
      [[mug, 1]],
      [[bowl, 1]],
    ] as Lines[]) {
      const entry = await arrived(order, lines);
      total += ((await refund(entry).expect(200)).body as ReturnDetail).refundMinor;
      order = await orderNow(order);
    }
    expect(total).toBe(order.totalMinor - order.shippingMinor);
    expect(order).toMatchObject({ refundedMinor: total, canReturn: false });
    // Shipping was kept, so not everything went back.
    expect(order.payment).toBe('simulatedPartRefund');
    expect(await onHand(mug)).toBe(10);
    await ledgerIsClean();
  });

  it('marks an order refunded once all of the payment went back', async () => {
    const order = await sent([mug, 1]);
    // As if this shop had sent it for free.
    await Order.updateOne({ _id: order.id }, { $inc: { totalMinor: -600, shippingMinor: -600 } });
    await Payment.updateOne({ orderId: order.id }, { $inc: { amountMinor: -600 } });
    await refund(await arrived(order, [[mug, 1]])).expect(200);
    const after = await orderNow(order);
    expect(after.payment).toBe('simulatedRefunded');
    expect(after.refundedMinor).toBe(after.paidMinor);
    const again = await ask(owner, after, [[mug, 1]]).expect(409);
    expect(again.body.error.message).toBe('Everything in this order was already refunded.');
  });
});

describe('what is refused', () => {
  it('needs an order that was sent, and never more units than were', async () => {
    const placed = await owner
      .post(`${W}/orders`)
      .send({ store, customerId, confirm: true, items: items([[mug, 2]]) })
      .expect(200);
    const early = await ask(owner, placed.body, [[mug, 1]]).expect(409);
    expect(early.body.error.code).toBe('INVALID_TRANSITION');

    const order = await sent([mug, 2]);
    const more = await ask(owner, order, [[mug, 3]]).expect(409);
    expect(more.body.error).toMatchObject({ code: 'TOO_MANY', fieldErrors: [{ path: 'items.0' }] });
    await ask(owner, order, [[bowl, 1]]).expect(404);
    await ask(owner, order, [[mug, 1]], { reason: 'free' }).expect(400);
    await ask(owner, order, []).expect(400);
    await ask(owner, order, [[mug, 1]], { refundMinor: 1 }).expect(400);
    expect(await ReturnModel.countDocuments({ orderId: order.id })).toBe(0);
  });

  it('frees the units of a rejected return', async () => {
    let order = await sent([mug, 1]);
    const entry = (await ask(owner, order, [[mug, 1]]).expect(200)).body as ReturnDetail;
    order = await orderNow(order);
    expect(order.canReturn).toBe(false);
    await ask(owner, order, [[mug, 1]]).expect(409);
    await act(owner, entry, 'reject').expect(400);
    const rejected = await act(owner, entry, 'reject', { reason: 'Used' }).expect(200);
    expect(rejected.body).toMatchObject({ status: 'rejected', refundMinor: 0, actions: [] });
    await act(owner, rejected.body, 'approve').expect(409);
    const second = await ask(owner, order, [[mug, 1]]).expect(200);
    expect(second.body.returnNo).toBe(`${order.orderNo}-R2`);
  });

  it('keeps imported orders to the shop they come from', async () => {
    const list = await owner.get(`${W}/orders?store=tarnwood-dhaka&status=completed`).expect(200);
    const order = await orderNow(list.body.items[0]);
    expect(order.canReturn).toBe(false);
    const variantId = order.items[0]?.variantId as string;
    const response = await ask(owner, order, [[variantId, 1]]).expect(409);
    expect(response.body.error.code).toBe('SOURCE_OWNED');
  });

  it('goes step by step', async () => {
    const order = await sent([mug, 2]);
    const asked = (await ask(owner, order, [[mug, 2]]).expect(200)).body as ReturnDetail;
    await act(owner, asked, 'receive', back([mug, 2])).expect(409);
    await refund(asked).expect(409);
    const approved = (await act(owner, asked, 'approve').expect(200)).body as ReturnDetail;
    expect((await act(owner, asked, 'approve').expect(409)).body.error.code).toBe(
      'CHANGED_ELSEWHERE',
    );
    await refund(approved).expect(409);
    await act(owner, approved, 'receive', back([mug, 3])).expect(409);
    await act(owner, approved, 'receive', back([bowl, 1])).expect(404);
    const nowhere = await act(owner, approved, 'receive', {
      items: [{ variantId: mug, restocked: 1 }],
    }).expect(409);
    expect(nowhere.body.error.code).toBe('LOCATION_REQUIRED');
    // Damaged goods need no place.
    const received = await act(owner, approved, 'receive', {
      items: [{ variantId: mug, restocked: 0 }],
    }).expect(200);
    expect(received.body).toMatchObject({ location: null, status: 'received' });
    expect(await onHand(mug)).toBe(8);
    await act(owner, received.body, 'reject', { reason: 'Too late' }).expect(409);
    await act(owner, received.body, 'complete', { refundMinor: 1 }).expect(409);
  });

  it('puts nothing into a location that is closed', async () => {
    const { workspaceId } = (await Location.findById(locationId)) ?? {};
    const closed = { workspaceId, code: 'OLD', name: 'Old shed', active: false, priority: 9 };
    const id = String((await new Location(closed).save())._id);
    const order = await sent([mug, 1]);
    const asked = (await ask(owner, order, [[mug, 1]]).expect(200)).body as ReturnDetail;
    const approved = (await act(owner, asked, 'approve').expect(200)).body as ReturnDetail;
    await act(owner, approved, 'receive', { ...back([mug, 1]), locationId: id }).expect(409);
    expect((await ReturnModel.findById(asked.id).lean())?.status).toBe('approved');
  });
});

describe('at the same time', () => {
  const codes = (responses: { status: number }[]) => responses.map((r) => r.status).sort();

  it('gives the last unit to one return', async () => {
    const order = await sent([mug, 1]);
    const both = await Promise.all([
      ask(owner, order, [[mug, 1]]),
      ask(support, order, [[mug, 1]]),
    ]);
    expect(codes(both)).toEqual([200, 409]);
    expect(await ReturnModel.countDocuments({ orderId: order.id })).toBe(1);
  });

  it('receives and refunds once', async () => {
    const order = await sent([mug, 2]);
    const asked = (await ask(owner, order, [[mug, 2]]).expect(200)).body as ReturnDetail;
    const approved = (await act(owner, asked, 'approve').expect(200)).body as ReturnDetail;
    const taken = await Promise.all(
      [owner, stockkeeper].map((user) => act(user, approved, 'receive', back([mug, 2]))),
    );
    expect(codes(taken)).toEqual([200, 409]);
    expect(await onHand(mug)).toBe(10);
    const received = taken.find((r) => r.status === 200)?.body as ReturnDetail;
    const given = await Promise.all([refund(received), refund(received, operations)]);
    expect(codes(given)).toEqual([200, 409]);
    expect((await orderNow(order)).refundedMinor).toBe(received.refundMinor);
    await ledgerIsClean();
  });

  it('repeats a request with the same key only once', async () => {
    const received = await arrived(await sent([mug, 1]), [[mug, 1]]);
    const headers = { 'Idempotency-Key': randomUUID() };
    const send = () =>
      owner
        .post(`${W}/returns/${received.id}/complete`, headers)
        .send({ version: received.version, refundMinor: received.refundMinor });
    const [first, second] = [await send(), await send()];
    expect([first.status, second.status]).toEqual([200, 200]);
    expect(second.body).toEqual(first.body);
    const entries = await AuditLog.countDocuments({
      resourceId: received.id,
      action: 'return.completed',
    });
    expect(entries).toBe(1);
  });

  it('refunds two returns of one order without giving back too much', async () => {
    const order = await sent([mug, 3]);
    const one = await arrived(order, [[mug, 1]]);
    const two = await arrived(await orderNow(order), [[mug, 2]]);
    const results = await Promise.all([refund(one), refund(two)]);
    // Either may find its amount changed by the other and is then shown the new one.
    for (const [i, entry] of [one, two].entries()) {
      if (results[i]?.status === 200) continue;
      const latest = (await owner.get(`${W}/returns/${entry.id}`)).body as ReturnDetail;
      await refund(latest).expect(200);
    }
    const after = await orderNow(order);
    expect(after.refundedMinor).toBe(after.totalMinor - after.shippingMinor);
  });
});

it('shows the shopper what was refunded and the workspace who did it', async () => {
  const list = (await owner.get(`${W}/returns?store=${store}&status=completed`)).body as Returns;
  const [entry] = list.items;
  const log = await owner.get(`${W}/audit-log?group=orders`).expect(200);
  expect(log.body.items.some((row: { resource: string }) => row.resource === 'return')).toBe(true);
  expect(
    log.body.items.find((row: { resourceId: string }) => row.resourceId === entry?.id),
  ).toMatchObject({ subject: entry?.returnNo });
});
