import { randomUUID } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  Integration as IntegrationView,
  Integrations,
  Job,
  Jobs,
  Notifications,
  ScenarioResult,
  ShopScenario,
} from '@axis/contracts';
import expected from '../../../tests/fixtures/expected-totals.json';
import {
  Customer,
  InboxMessage,
  Integration,
  InventoryBalance,
  JobModel,
  Movement,
  Order,
  ShopRecord,
  StoreModel,
  Variant,
  WorkspaceModel,
} from '../src/db/models';
import { claim, recoverLost, runJob } from '../src/worker/engine';
import { HANDLERS, plan, runDue, startWorker } from '../src/worker/worker';
import { sign, webhookSecret } from '../src/woocommerce/signature';
import { makeApp, openDemo, ORIGIN, signIn, useSeededDatabase, work } from './harness';

useSeededDatabase();
const { app } = makeApp({ DEMO_MAX_COPIES: '200' });
const SECRET = 'test-secret-that-is-long-enough-000';
const W = '/workspaces/tarnwood';
const NOVEMBER = 'store=tarnwood-dhaka&from=2026-11-01&to=2026-11-30';
const after = expected.stores['tarnwood-dhaka'].afterSync;
type User = Awaited<ReturnType<typeof signIn>>;

/** Every test gets a private copy with its own simulated shop. */
let owner: User;
let shop: IntegrationView;
let ref: string;
const load = async (user = owner) => {
  const list = (await user.get(`${W}/integrations`).expect(200)).body as Integrations;
  const id = list.items[0]?.id;
  return (await user.get(`${W}/integrations/${id}`).expect(200)).body as IntegrationView;
};
beforeEach(async () => {
  owner = await openDemo(app);
  shop = await load();
  ref = shop.webhookPath.split('/').at(-1) ?? '';
});
const job = async (id: string | null) =>
  (await owner.get(`${W}/activity/${id}`).expect(200)).body as Job;
const jobs = async (query = '') =>
  (await owner.get(`${W}/activity?limit=100${query}`).expect(200)).body as Jobs;
const alerts = async (user = owner) =>
  (await user.get(`${W}/notifications`).expect(200)).body as Notifications;
const configure = async (change: object) => {
  const { version, state, answer, everyMinutes } = await load();
  await owner
    .patch(`${W}/integrations/${shop.id}`)
    .send({ version, state, answer, everyMinutes, ...change })
    .expect(200);
};
const sync = async () => {
  const { version } = await load();
  const response = await owner.post(`${W}/integrations/${shop.id}/sync`).send({ version });
  expect(response.status).toBe(200);
  return response.body.jobId as string;
};
const happens = async (scenario: ShopScenario) =>
  (await owner.post(`${W}/integrations/${shop.id}/scenarios`).send({ scenario }).expect(200))
    .body as ScenarioResult;
const summary = async () =>
  (await owner.get(`${W}/dashboard/summary?${NOVEMBER}`).expect(200)).body.current;
const stored = async (externalId: string) => {
  const integration = await Integration.findById(shop.id).orFail().lean();
  return Order.findOne({ storeId: integration.storeId, externalId }).lean();
};

/** Posts bytes to the public address, the way another server would. */
interface Post {
  body?: string;
  signature?: string;
  topic?: string;
  delivery?: string;
  to?: string;
  type?: string;
}
const post = ({ body = '{}', signature, topic, delivery, to = ref, type }: Post) =>
  request(app)
    .post(`/api/v1/webhooks/woocommerce/${to}`)
    .set({
      'Content-Type': type ?? 'application/json',
      'X-WC-Webhook-Topic': topic ?? 'order.updated',
      'X-WC-Webhook-Signature': signature ?? sign(body, webhookSecret(ref, SECRET)),
      'X-WC-Webhook-Delivery-ID': delivery ?? randomUUID(),
    })
    .send(body);
/** An order the simulated shop has and AXIS does not. */
const missing = async () => {
  const record = await ShopRecord.findOne({ integrationId: shop.id, number: 1058 }).orFail().lean();
  return record.payload as Record<string, unknown>;
};

describe('the webhook address', () => {
  it('takes a signed order, answers at once, and the worker saves it', async () => {
    const payload = await missing();
    const body = JSON.stringify(payload);
    const answer = await post({ body, topic: 'order.created' }).expect(200);
    expect(answer.body).toEqual({ result: 'accepted' });
    expect(await stored('1058')).toBeNull();
    const [waiting] = (await load()).inbox;
    expect(waiting).toMatchObject({ outcome: 'waiting', order: '1058', repeats: 0 });

    await work();
    expect(await stored('1058')).toMatchObject({
      orderNo: 'DH-1058',
      status: 'confirmed',
      paymentStatus: 'simulatedPaid',
      sourceStatus: 'processing',
      totalMinor: 199_920,
    });
    expect((await load()).inbox[0]).toMatchObject({ outcome: 'created' });
    expect(await job(waiting?.jobId ?? null)).toMatchObject({
      state: 'succeeded',
      result: 'New order saved',
      attempts: [{ ok: true, category: null }],
    });
  });

  it.each<[string, Post]>([
    ['no signature', { signature: '' }],
    ['a guessed signature', { signature: sign('{}', 'guess') }],
    ['a signature for other bytes', { body: '{"id": 1}', signature: sign('{"id":1}', 'x') }],
  ])('refuses %s and keeps nothing', async (_, change) => {
    const before = await InboxMessage.countDocuments();
    const answer = await post(change).expect(401);
    expect(answer.body.error.code).toBe('BAD_SIGNATURE');
    expect(await InboxMessage.countDocuments()).toBe(before);
  });

  it('checks the exact bytes, not what they mean', async () => {
    const compact = JSON.stringify(await missing());
    const spaced = JSON.stringify(await missing(), null, 2);
    const signature = sign(compact, webhookSecret(ref, SECRET));
    await post({ body: spaced, signature }).expect(401);
    await post({ body: compact, signature }).expect(200);
  });

  it('says the same for unknown and paused, whatever the signature', async () => {
    const unknown = await post({ to: 'f'.repeat(24) }).expect(404);
    await post({ to: 'nope' }).expect(404);
    await configure({ state: 'paused' });
    const paused = await post({}).expect(404);
    expect(paused.body.error.message).toBe(unknown.body.error.message);
  });

  it('refuses the secret of another shop', async () => {
    const other = await openDemo(app);
    const theirs = (await load(other)).webhookPath.split('/').at(-1) ?? '';
    expect(theirs).not.toBe(ref);
    await post({ signature: sign('{}', webhookSecret(theirs, SECRET)) }).expect(401);
  });

  it('needs no session, but accepts nothing that is not a webhook', async () => {
    await post({ body: 'webhook_id=12', type: 'application/x-www-form-urlencoded', signature: 'x' })
      .expect(200)
      .expect({ result: 'pong' });
    await post({ topic: 'coupon.created' }).expect(200).expect({ result: 'ignored' });
    await post({ body: 'not json' }).expect(400);
    await post({ delivery: '../../x' }).expect(400);
    await post({ body: JSON.stringify({ filler: 'x'.repeat(300_000) }) }).expect(413);
    await post({}).set('Content-Encoding', 'gzip').expect(415);
    expect((await load()).inbox).toHaveLength(2);
  });

  it('counts a repeated delivery without processing it again', async () => {
    const delivery = randomUUID();
    const body = JSON.stringify(await missing());
    const answers = await Promise.all(
      [1, 2, 3, 4].map(() => post({ body, delivery }).then((answer) => answer.body.result)),
    );
    expect(answers.sort()).toEqual(['accepted', 'duplicate', 'duplicate', 'duplicate']);
    await work();
    expect((await load()).inbox[0]).toMatchObject({ outcome: 'created', repeats: 3 });
    const integration = await Integration.findById(shop.id).orFail();
    expect(await Order.countDocuments({ storeId: integration.storeId, externalId: '1058' })).toBe(
      1,
    );
    // The same content under a new delivery ID changes nothing either.
    await post({ body }).expect(200);
    await work();
    expect((await load()).inbox[0]).toMatchObject({ outcome: 'unchanged' });
  });

  it('never lets older news replace newer, in whatever order it arrives', async () => {
    const payload = await missing();
    const at = (minute: number) => `2026-11-30T10:0${minute}:00`;
    const send = async (status: string, minute: number) => {
      await post({ body: JSON.stringify({ ...payload, status, date_modified_gmt: at(minute) }) });
      await work();
      return (await load()).inbox[0]?.outcome;
    };
    expect(await send('completed', 5)).toBe('created');
    expect(await send('processing', 3)).toBe('stale');
    expect(await stored('1058')).toMatchObject({ status: 'completed', sourceStatus: 'completed' });
    expect(await send('refunded', 7)).toBe('updated');
    expect(await stored('1058')).toMatchObject({
      status: 'cancelled',
      fulfillmentStatus: 'unfulfilled',
    });
  });

  it('keeps a deleted order cancelled when late news arrives', async () => {
    await post({ topic: 'order.deleted', body: '{"id":1057}' });
    await work();
    expect((await load()).inbox[0]?.outcome).toBe('unchanged');
    await post({ topic: 'order.deleted', body: '{"id":1055}' });
    await work();
    expect(await stored('1055')).toMatchObject({ status: 'cancelled', sourceStatus: 'deleted' });
    const record = await ShopRecord.findOne({ integrationId: shop.id, number: 1055 }).orFail();
    const payload = { ...(record.payload as object), date_modified_gmt: '2026-11-30T20:00:00' };
    await post({ body: JSON.stringify(payload) });
    await work();
    expect((await load()).inbox[0]?.outcome).toBe('stale');
    expect(await stored('1055')).toMatchObject({ status: 'cancelled' });
  });

  it('keeps no phone number or address, and no name once it is done', async () => {
    await post({ body: JSON.stringify(await missing()) });
    const id = { integrationId: shop.id };
    const waiting = await InboxMessage.findOne(id).sort({ receivedAt: -1 }).lean();
    expect(JSON.stringify(waiting)).not.toMatch(/000-0000|Example Road|192\.0\.2|Invented note/);
    expect(JSON.stringify(waiting)).toContain('example.test');
    const jobId = String(waiting?.jobId);
    // It is not shown even while it is still needed.
    expect(JSON.stringify(await job(jobId))).not.toMatch(/example\.test|Customer 0/);
    await work();
    const done = await InboxMessage.findById(waiting?._id).lean();
    expect(JSON.stringify(done)).not.toMatch(/example\.test|Customer 0/);
  });
});

describe('a failure that cannot be repaired by waiting', () => {
  it('stops at once, tells people, and can be tried again or closed', async () => {
    const { answers, order } = await happens('wrongCurrency');
    expect(answers).toEqual([{ status: 200, result: 'accepted' }]);
    await work();
    const { items, counts } = await jobs('&show=attention');
    expect(counts.attention).toBe(2);
    const stopped = await job(items[0]?.id ?? null);
    expect(stopped).toMatchObject({
      state: 'failed',
      tries: 1,
      canRetry: true,
      canClose: true,
      attempts: [{ ok: false, category: 'unsupported' }],
    });
    expect(stopped.result).toBe('The order is in USD, but this store keeps its books in BDT.');
    expect((await alerts()).items[0]).toMatchObject({
      severity: 'critical',
      target: { kind: 'job', id: stopped.id },
    });
    expect(await stored(order)).toBeNull();

    const url = `${W}/activity/${stopped.id}`;
    await owner.post(`${url}/retry`).send({ tries: 0 }).expect(409);
    await owner.post(`${url}/retry`).send({ tries: 1 }).expect(200);
    await owner.post(`${url}/retry`).send({ tries: 1 }).expect(409);
    await work();
    expect(await job(stopped.id)).toMatchObject({ state: 'failed', tries: 2 });
    // One problem, one alert, however often it fails.
    const about = (await alerts()).items.filter((item) => item.target.id === stopped.id);
    expect(about).toHaveLength(1);
    const message = async () =>
      JSON.stringify(await InboxMessage.findOne({ jobId: stopped.id }).lean());
    expect(await message()).toContain('example.test');
    const closed = await owner.post(`${url}/close`).send({ tries: 2 }).expect(200);
    // Nobody needs the person in it any more.
    expect(await message()).not.toContain('example.test');
    expect(closed.body).toMatchObject({ state: 'cancelled', canRetry: false, canClose: false });
    expect((await jobs()).counts.attention).toBe(1);
  });

  it('allows ten tries in all', async () => {
    await happens('wrongCurrency');
    await work();
    const id = (await jobs('&show=attention')).items[0]?.id ?? '';
    for (let tries = 1; tries < 10; tries += 1) {
      await owner.post(`${W}/activity/${id}/retry`).send({ tries }).expect(200);
      await work();
    }
    expect(await job(id)).toMatchObject({ tries: 10, canRetry: false, canClose: true });
    await owner.post(`${W}/activity/${id}/retry`).send({ tries: 10 }).expect(409);
  });
});

describe('a sync', () => {
  it('brings what was missed, exactly as calculated without this code', async () => {
    expect((await summary()).netSalesMinor).not.toBe(after.netSalesMinor);
    expect(shop).toMatchObject({ stale: true, stopped: 1, problem: { category: 'timeout' } });
    const id = await sync();
    await work();
    expect(await job(id)).toMatchObject({
      state: 'succeeded',
      result: `${after.created} new, ${after.updated} updated`,
    });
    expect(await summary()).toMatchObject({
      netSalesMinor: after.netSalesMinor,
      orderCount: after.orderCount,
    });
    const now = await load();
    expect(now).toMatchObject({
      stale: false,
      problem: null,
      stopped: 0,
      waiting: 0,
      orders: after.orders,
    });
    expect(now.runs[0]).toMatchObject({ state: 'succeeded', created: 4, updated: 1, rejected: 0 });
    // The failed sync before it no longer needs anybody.
    expect((await jobs('&show=done')).items[1]).toMatchObject({
      state: 'cancelled',
      result: 'Closed, because a later sync succeeded.',
    });
  });

  it('changes nothing when it runs again', async () => {
    await sync();
    await work();
    const before = await summary();
    const movements = await Movement.countDocuments();
    const id = await sync();
    await work();
    expect(await job(id)).toMatchObject({ result: '0 new, 0 updated' });
    expect(await summary()).toEqual(before);
    expect(await Movement.countDocuments()).toBe(movements);
  });

  it('takes over prices and stock levels, with an entry in the ledger', async () => {
    const integration = await Integration.findById(shop.id).orFail();
    const variant = { storeId: integration.storeId, sku: 'NKC-RED' };
    const { _id: variantId } = await Variant.findOne(variant).orFail();
    const before = await InventoryBalance.findOne({ variantId }).orFail();
    const record = await ShopRecord.findOne({ 'payload.sku': 'NKC-RED', integrationId: shop.id });
    const payload = { ...(record?.payload as object), price: '1250.00' };
    await ShopRecord.updateOne({ _id: record?._id }, { payload });
    await sync();
    await work();
    const balance = await InventoryBalance.findOne({ variantId }).orFail();
    expect((await Variant.findById(variantId).orFail()).priceMinor).toBe(125_000);
    expect(before.onHand - balance.onHand).toBe(2);
    expect(await Movement.findOne({ variantId }).sort({ createdAt: -1 }).lean()).toMatchObject({
      type: 'adjusted',
      onHandChange: -2,
      onHandAfter: balance.onHand,
    });
  });

  it('adds products it does not know, with their variants', async () => {
    const product = (number: number, fields: object) => ({
      integrationId: shop.id,
      kind: 'product' as const,
      number,
      modifiedAt: new Date(),
      payload: { id: number, status: 'publish', price: '10.00', manage_stock: true, ...fields },
    });
    const { workspaceId } = await Integration.findById(shop.id).orFail();
    const named = { name: 'Reed fan', categories: [{ name: 'Home' }] };
    const child = { type: 'variation', parent_id: 300, stock_quantity: 3 };
    await ShopRecord.insertMany(
      [
        product(300, { ...named, type: 'variable', sku: '', stock_quantity: null }),
        product(301, { ...child, sku: 'FAN-S', attributes: [{ option: 'Small' }] }),
        product(302, { ...child, sku: 'FAN-L', attributes: [{ option: 'Large' }] }),
      ].map((row) => ({ ...row, workspaceId })),
    );
    await sync();
    await work();
    const list = await owner.get(`${W}/products?store=tarnwood-dhaka&q=reed`).expect(200);
    expect(list.body.items).toHaveLength(1);
    const { body } = await owner.get(`${W}/products/${list.body.items[0].id}`).expect(200);
    expect(body.variants.map((v: { sku: string; label: string }) => [v.sku, v.label])).toEqual([
      ['FAN-L', 'Large'],
      ['FAN-S', 'Small'],
    ]);
  });

  it('finds an event that got lost', async () => {
    await sync();
    await work();
    const { order, answers } = await happens('lost');
    expect(answers).toEqual([]);
    await work();
    expect(await stored(order)).toBeNull();
    const id = await sync();
    await work();
    expect(await job(id)).toMatchObject({ result: '1 new, 0 updated' });
    expect(await stored(order)).toMatchObject({ status: 'confirmed' });
  });

  it('goes on after an order it cannot use, and says which', async () => {
    const { order } = await happens('wrongCurrency');
    await work();
    await sync();
    await work();
    const [run] = (await load()).runs;
    expect(run).toMatchObject({ state: 'succeeded', created: 4, rejected: 1 });
    expect(run?.issues).toEqual([
      `Order ${order}: The order is in USD, but this store keeps its books in BDT.`,
    ]);
  });

  it('allows one at a time and can be paused away', async () => {
    const id = await sync();
    const { version } = await load();
    await owner.post(`${W}/integrations/${shop.id}/sync`).send({ version }).expect(409);
    await configure({ state: 'paused' });
    expect(await job(id)).toMatchObject({ state: 'cancelled', tries: 0 });
    const paused = await load();
    await owner
      .post(`${W}/integrations/${shop.id}/sync`)
      .send({ version: paused.version })
      .expect(409);
    await work();
    expect((await load()).orders).toBe(shop.orders);
    await configure({ state: 'active' });
    await sync();
    await work();
    expect((await load()).orders).toBe(after.orders);
  });

  it('waits as long as the shop asks after too many requests, then succeeds', async () => {
    await configure({ answer: 'limitOnce' });
    const id = await sync();
    await work();
    const waiting = await job(id);
    expect(waiting).toMatchObject({ state: 'retrying', attempts: [{ category: 'rateLimited' }] });
    expect(waiting.nextInSeconds).toBeGreaterThan(17);
    expect((await load()).problem).toMatchObject({ category: 'rateLimited' });
    await work();
    expect(await job(id)).toMatchObject({ state: 'retrying', tries: 1 });
    await work({ retries: true });
    expect(await job(id)).toMatchObject({ state: 'succeeded', tries: 2 });
    expect((await load()).problem).toBeNull();
  });

  it('gives up after four timeouts, alerts once, and recovers by hand', async () => {
    await configure({ answer: 'fail' });
    const id = await sync();
    const delays: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      await work({ retries: true });
      delays.push((await job(id)).nextInSeconds ?? -1);
    }
    // Each wait is about four times the last, a little spread out.
    expect(delays[0]).toBeGreaterThanOrEqual(15);
    expect(delays[1]).toBeGreaterThanOrEqual(60);
    expect(delays[2]).toBeGreaterThanOrEqual(240);
    expect(delays[3]).toBe(-1);
    expect(await job(id)).toMatchObject({ state: 'dead', tries: 4, canRetry: true });
    expect((await alerts()).items.filter((item) => item.target.id === id)).toHaveLength(1);
    // Nothing goes on trying by itself.
    await work({ retries: true });
    expect(await job(id)).toMatchObject({ tries: 4 });

    await configure({ answer: 'accept' });
    await owner.post(`${W}/activity/${id}/retry`).send({ tries: 4 }).expect(200);
    await work();
    expect(await job(id)).toMatchObject({ state: 'succeeded', tries: 5 });
    expect((await load()).orders).toBe(after.orders);
  });

  it('keeps only one open sync when an old one is tried again', async () => {
    const failed = (await jobs('&show=attention')).items[0]?.id ?? '';
    await sync();
    await owner.post(`${W}/activity/${failed}/retry`).send({ tries: 4 }).expect(409);
  });

  it('answers a test without saving anything', async () => {
    const { version } = shop;
    const test = async () =>
      (
        await owner
          .post(`${W}/integrations/${shop.id}/test`)
          .send({ version: (await load()).version })
      ).body;
    expect(await test()).toMatchObject({ ok: true });
    expect((await load()).version).toBe(version);
    await configure({ answer: 'fail' });
    expect(await test()).toEqual({
      ok: false,
      message: 'The shop did not answer in time (simulated).',
    });
  });
});

describe('the cursor', () => {
  /** Puts many orders into the other shop, two pages and more. */
  const fill = async (count: number, second = (i: number) => i) => {
    const { workspaceId } = await Integration.findById(shop.id).orFail();
    const payload = await missing();
    const start = Date.UTC(2026, 10, 30, 6);
    await ShopRecord.insertMany(
      Array.from({ length: count }, (_, i) => {
        const modifiedAt = new Date(start + second(i) * 1000);
        const number = 5000 + i;
        const date_modified_gmt = modifiedAt.toISOString().slice(0, 19);
        return {
          ...{ workspaceId, integrationId: shop.id, kind: 'order', number, modifiedAt },
          payload: { ...payload, id: number, number: String(number), date_modified_gmt },
        };
      }),
    );
  };

  it('reads page after page and misses none, even when all changed in one second', async () => {
    await fill(47, () => 0);
    await sync();
    await work();
    const [run] = (await load()).runs;
    expect(run).toMatchObject({ created: 47 + after.created, state: 'succeeded' });
    expect(run?.pages).toBeGreaterThan(2);
  });

  it('stays behind an incomplete page and carries on from there after a crash', async () => {
    await fill(50);
    // The third page holds something that is no order at all.
    const broken = await ShopRecord.findOne({ integrationId: shop.id, number: 5045 }).orFail();
    await sync();
    const context = await claim('crashing');
    if (!context) throw new Error('Nothing to do');
    let pages = 0;
    const keep = context.keep.bind(context);
    // The process dies in the middle of saving the third page.
    const dying = {
      ...context,
      keep: async (tx: Parameters<typeof keep>[0]) => {
        await keep(tx);
        pages += 1;
        if (pages === 4) throw new Error('process killed');
      },
    };
    await expect(HANDLERS.sync.run(dying)).rejects.toThrow('process killed');
    const saved = await Integration.findById(shop.id).orFail();
    const run = (await load()).runs[0];
    expect(run).toMatchObject({ pages: 2, state: 'running' });
    expect(run?.created).toBeLessThan(50);
    // The cursor is where the last whole page ended, before anything unread.
    expect(saved.cursorAt?.getTime()).toBeLessThan(broken.modifiedAt.getTime());
    expect(await stored('5049')).toBeNull();

    await JobModel.updateOne({ _id: context.job._id }, { leaseUntil: new Date(0) });
    await recoverLost(HANDLERS);
    expect(await job(String(context.job._id))).toMatchObject({
      state: 'retrying',
      attempts: [{ ok: false, category: 'interrupted' }],
    });
    await work({ retries: true });
    expect(await job(String(context.job._id))).toMatchObject({ state: 'succeeded', tries: 2 });
    expect((await load()).orders).toBe(after.orders + 50);
  });
});

describe('workers', () => {
  it('never take the same job twice, and one shop works on one job at a time', async () => {
    await happens('newOrder');
    await happens('newOrder');
    const other = await openDemo(app);
    const theirs = await load(other);
    await other.post(`${W}/integrations/${theirs.id}/scenarios`).send({ scenario: 'newOrder' });
    const claims = await Promise.all(['a', 'b', 'c', 'd', 'e'].map((id) => claim(id)));
    const taken = claims.flatMap((context) => (context ? [String(context.job._id)] : []));
    expect(new Set(taken).size).toBe(taken.length);
    expect(await claim('late')).toBeNull();
    await Promise.all(claims.map((context) => context && runJob(HANDLERS, context)));
    await work();
    expect((await load()).waiting).toBe(0);
  });

  it('count a lost try, hand the job on, and ignore the worker that comes back', async () => {
    const { order } = await happens('newOrder');
    const first = await claim('first');
    if (!first) throw new Error('Nothing to do');
    const id = String(first.job._id);
    expect(await job(id)).toMatchObject({ state: 'running', attempts: [{ ok: null, ms: null }] });
    // Nobody else may take it while the lease holds.
    expect(await recoverLost(HANDLERS)).toBe(0);
    await JobModel.updateOne({ _id: id }, { leaseUntil: new Date(0) });
    expect(await recoverLost(HANDLERS)).toBe(1);
    await work({ retries: true });
    expect(await job(id)).toMatchObject({ state: 'succeeded', tries: 2 });
    // The first worker wakes up and wants to finish. Its result is not taken.
    await runJob(HANDLERS, first);
    expect(await job(id)).toMatchObject({ state: 'succeeded', tries: 2 });
    const integration = await Integration.findById(shop.id).orFail();
    expect(await Order.countDocuments({ storeId: integration.storeId, externalId: order })).toBe(1);
  });

  it('repeat nothing when the end of a finished job was not recorded', async () => {
    const { order } = await happens('newOrder');
    await work();
    const newest = (await jobs('&type=webhook')).items[0]?.id;
    const done = await JobModel.findById(newest).orFail();
    const saved = await stored(order);
    // As if the process had died between saving the order and closing the job.
    await JobModel.updateOne(
      { _id: done._id },
      { state: 'running', leaseUntil: new Date(0), attempts: [{ at: new Date() }] },
    );
    await recoverLost(HANDLERS);
    await work({ retries: true });
    expect(await job(String(done._id))).toMatchObject({ state: 'failed' });
    expect(await stored(order)).toEqual(saved);
  });

  it('stop after four lost tries instead of looping for ever', async () => {
    await happens('newOrder');
    let id = '';
    for (let i = 0; i < 4; i += 1) {
      await JobModel.updateMany({ state: 'retrying' }, { dueAt: new Date(0) });
      id = String((await claim('dying'))?.job._id);
      await JobModel.updateOne({ _id: id }, { leaseUntil: new Date(0) });
      await recoverLost(HANDLERS);
    }
    expect(await job(id)).toMatchObject({ state: 'dead', tries: 4 });
  });

  it('finish what they began before they stop, and report that they are gone', async () => {
    const { order } = await happens('newOrder');
    const worker = startWorker({ poll: 20, planEvery: 50 });
    await vi.waitFor(async () => expect(await stored(order)).not.toBeNull(), 10_000);
    expect((await jobs()).worker).toMatchObject({ running: true });
    await worker.stop();
    expect((await jobs()).worker).toMatchObject({ running: false });
    expect(await JobModel.countDocuments({ state: 'running' })).toBe(0);
    await happens('newOrder');
    expect((await load()).waiting).toBe(1);
  });

  it('start automatic syncs when they are due, once', async () => {
    await configure({ everyMinutes: 15 });
    await plan();
    expect((await load()).waiting).toBe(0);
    await Integration.updateOne({ _id: shop.id }, { nextSyncAt: new Date(0) });
    await Promise.all([plan(), plan()].map((run) => run.catch(() => undefined)));
    await plan();
    const { runs, waiting } = await load();
    expect(waiting).toBe(1);
    expect(runs[0]).toMatchObject({ startedBy: 'Schedule' });
    await work();
    expect((await load()).orders).toBe(after.orders);
    const { nextSyncAt } = await Integration.findById(shop.id).orFail();
    expect(nextSyncAt?.getTime()).toBeGreaterThan(Date.now() + 13 * 60_000);
  });
});

describe('what can happen in the simulated shop', () => {
  it('shows a new order, a change and late news', async () => {
    const { order } = await happens('newOrder');
    await work();
    expect(await stored(order)).toMatchObject({ sourceStatus: 'processing' });
    expect((await happens('orderChanged')).order).toBe(order);
    await work();
    expect(await stored(order)).toMatchObject({ sourceStatus: 'completed' });
    const late = await happens('outOfOrder');
    expect(late.answers).toHaveLength(2);
    await work();
    expect(await stored(late.order)).toMatchObject({ sourceStatus: 'completed' });
    expect(
      (await load()).inbox
        .slice(0, 2)
        .map((item) => item.outcome)
        .sort(),
    ).toEqual(['created', 'stale']);
  });
  it('shows a repeated and a forged message', async () => {
    expect((await happens('repeated')).answers.map((answer) => answer.result)).toEqual([
      'accepted',
      'duplicate',
    ]);
    const { answers, order } = await happens('forged');
    expect(answers).toEqual([{ status: 401, result: 'The signature does not match.' }]);
    await work();
    expect(await stored(order)).toBeNull();
  });
  it('opens no connection for any of it', async () => {
    const calls = [
      vi.spyOn(http, 'request'),
      vi.spyOn(https, 'request'),
      vi.spyOn(https, 'get'),
      vi.spyOn(globalThis, 'fetch'),
    ];
    // The test itself talks to the API over http, so this part goes around it.
    await JobModel.updateMany({ state: 'retrying' }, { dueAt: new Date(0) });
    await happens('newOrder');
    await sync();
    calls.forEach((call) => call.mockClear());
    await plan();
    await runDue();
    for (const call of calls) expect(call).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});

describe('boundaries', () => {
  it('keep integrations, jobs and alerts of one workspace from another', async () => {
    const other = await openDemo(app);
    const { version, answer } = shop;
    const settings = { version, state: 'paused', answer, everyMinutes: 0 };
    await other.get(`${W}/integrations/${shop.id}`).expect(404);
    await other.patch(`${W}/integrations/${shop.id}`).send(settings).expect(404);
    for (const action of ['sync', 'test']) {
      await other.post(`${W}/integrations/${shop.id}/${action}`).send({ version }).expect(404);
    }
    const scenario = { scenario: 'newOrder' };
    await other.post(`${W}/integrations/${shop.id}/scenarios`).send(scenario).expect(404);
    const mine = (await jobs('&show=attention')).items[0]?.id;
    await other.get(`${W}/activity/${mine}`).expect(404);
    await other.post(`${W}/activity/${mine}/retry`).send({ tries: 4 }).expect(404);
    await other.post(`${W}/activity/${mine}/close`).send({ tries: 4 }).expect(404);
    const alert = (await alerts()).items[0]?.id;
    await other.post(`${W}/notifications/${alert}/read`).send({ read: true }).expect(404);
    expect(
      (await other.get(`${W}/activity?integration=${shop.id}`).expect(200)).body.items,
    ).toEqual([]);
  });

  it('let roles do only what they may', async () => {
    const operations = await signIn(app, 'operations@example.test');
    const seen = await load(operations);
    const { version, state, answer } = seen;
    await operations
      .patch(`${W}/integrations/${seen.id}`)
      .send({ version, state, answer, everyMinutes: 0 })
      .expect(403);
    const inventory = await signIn(app, 'inventory@example.test');
    const [stopped] = (await inventory.get(`${W}/activity?show=attention`).expect(200)).body.items;
    expect((await inventory.get(`${W}/activity/${stopped.id}`).expect(200)).body).toMatchObject({
      canRetry: false,
      canClose: false,
    });
    await inventory.post(`${W}/activity/${stopped.id}/retry`).send({ tries: 4 }).expect(403);
    // Alerts follow the role, too.
    const marketing = await signIn(app, 'marketing@example.test');
    const kinds = (await alerts(marketing)).items.map((item) => item.target.kind);
    expect(kinds).not.toContain('job');
    expect(kinds).not.toContain('inventory');
    const alert = (await alerts(operations)).items.find((item) => item.target.kind === 'job')?.id;
    await marketing.post(`${W}/notifications/${alert}/read`).send({ read: true }).expect(404);
  });

  it('remember per person what was read', async () => {
    const before = await alerts();
    const id = before.items[0]?.id;
    for (let i = 0; i < 2; i += 1) {
      await owner.post(`${W}/notifications/${id}/read`).send({ read: true }).expect(204);
    }
    expect(await alerts()).toMatchObject({ unread: before.unread - 1 });
  });

  it('have no place for an address, a key or a script', async () => {
    const { version, state, answer, everyMinutes } = shop;
    for (const extra of [{ url: 'https://x' }, { secret: 'x' }, { mode: 'live' }]) {
      await owner
        .patch(`${W}/integrations/${shop.id}`)
        .send({ version, state, answer, everyMinutes, ...extra })
        .expect(400);
    }
    const text = JSON.stringify(await load());
    expect(text).not.toContain(webhookSecret(ref, SECRET));
    expect(text).not.toMatch(/secret|token/i);
  });

  it('removes everything with a demo copy', async () => {
    const { workspaceId } = await Integration.findById(shop.id).orFail();
    await owner.post('/auth/logout').send({}).expect(204);
    await request(app).post('/api/v1/demo/sessions').set('Origin', ORIGIN).send({}).expect(200);
    for (const model of [Integration, InboxMessage, JobModel, ShopRecord, Customer]) {
      expect(await (model as typeof Integration).countDocuments({ workspaceId })).toBe(0);
    }
    expect(await WorkspaceModel.countDocuments({ _id: workspaceId })).toBe(0);
    expect(await StoreModel.countDocuments({ workspaceId })).toBe(0);
  });
});
