import { randomUUID } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONSENT_VERSION, MAX_ATTEMPTS, MAX_ATTEMPTS_TOTAL } from '@axis/commerce-domain';
import type {
  Diagnostics,
  Funnel,
  Source,
  TrackedEventDetail,
  TrackedEvents,
} from '@axis/contracts';
import expected from '../../../tests/fixtures/expected-totals.json';
import { AuditLog, EventDelivery, TrackingEvent } from '../src/db/models';
import { dispatchDue } from '../src/services/dispatch';
import { makeApp, openDemo, ORIGIN, signIn, useSeededDatabase } from './harness';

useSeededDatabase();
const { app } = makeApp({ DEMO_MAX_COPIES: '200' });
const W = '/workspaces/tarnwood';
const SHOP = '/public/stores/tarnwood-home';
const store = 'tarnwood-home';
type User = Awaited<ReturnType<typeof signIn>>;
type Answer = { analytics: boolean; marketing: boolean };

const YES = { analytics: true, marketing: true };
const NO = { analytics: false, marketing: false };
const id = () => randomUUID();
const visitor = (answer: Answer = YES, version = CONSENT_VERSION) => ({
  visit: id(),
  version,
  ...answer,
});
type Visitor = ReturnType<typeof visitor>;
const mug = [{ sku: 'MUG-SAND', quantity: 2 }];
const seen = (name: string, extra: object = {}, answer: Answer = YES) => ({
  name,
  id: id(),
  age: 0,
  ...answer,
  ...(name === 'PageView' ? { page: 'catalog' } : name === 'Purchase' ? {} : { items: mug }),
  ...extra,
});

/** A visitor in a private copy, so tests never meet each other's events. */
let owner: User;
let sources: Source[];
const listSources = async (user = owner) =>
  (await user.get(`${W}/pixel-configs?store=${store}`).expect(200)).body.items as Source[];
const meta = () => sources.find((s) => s.provider === 'metaSimulator') as Source;
const own = () => sources.find((s) => s.provider === 'firstParty') as Source;
beforeEach(async () => {
  owner = await openDemo(app);
  sources = await listSources();
});
const send = async (who: Visitor, events: object[], user = owner) =>
  (
    await user
      .post(`${SHOP}/events`)
      .send({ ...who, events })
      .expect(200)
  ).body.results as string[];
const edit = async (source: Source, change: object) => {
  const { version, name, events, consent, behaviour, state } = source;
  const body = { version, name, events, consent, behaviour, state, ...change };
  return owner.patch(`${W}/pixel-configs/${source.id}`).send(body);
};
const list = async (source: Source, query = '') =>
  (await owner.get(`${W}/tracking/events?source=${source.id}&${query}`).expect(200))
    .body as TrackedEvents;
const find = async (eventId: string): Promise<TrackedEventDetail> => {
  const event = await TrackingEvent.findOne({ eventId }).lean();
  return (await owner.get(`${W}/tracking/events/${event?._id}`).expect(200)).body;
};
const result = (event: TrackedEventDetail, source: Source) =>
  event.deliveries.find((d) => d.source.id === source.id);
const buy = async (tracking?: object, extra: object = {}, key: string = id()) => {
  const cart = await owner.get(`${SHOP}/cart?items=MUG-SAND:2`);
  return owner.post(`${SHOP}/checkout`, { 'Idempotency-Key': key }).send({
    items: mug,
    expectedTotalMinor: cart.body.totalMinor,
    payment: 'approve',
    ...(tracking ? { tracking } : {}),
    ...extra,
  });
};
/** Moves the next try into the past, as if time had gone by. */
const skipWait = () => EventDelivery.updateMany({ state: 'queued' }, { dueAt: new Date(0) });

describe('the seeded events', () => {
  let marketing: User;
  beforeAll(async () => {
    marketing = await signIn(app, 'marketing@example.test');
  });

  it.each(['Shop visits', 'Meta simulator'] as const)(
    'match an independent count for %s',
    async (name) => {
      const wanted = expected.stores['tarnwood-home'].tracking[name];
      const source = (await listSources(marketing)).find((s) => s.name === name) as Source;
      const funnel = (
        await marketing.get(
          `${W}/tracking/funnel?source=${source.id}&from=2026-11-17&to=2026-11-30`,
        )
      ).body as Funnel;
      expect(funnel.steps.map((step) => step.visits)).toEqual(wanted.visits);
      expect(funnel.purchases).toEqual({ count: wanted.purchases, valueMinor: wanted.valueMinor });
      expect(funnel.leftOut).toMatchObject({
        consent: wanted.blocked,
        failed: wanted.failed,
        repeated: wanted.repeated,
        tests: 0,
      });
      const { lastDay } = wanted;
      const day = (await marketing.get(`${W}/tracking/diagnostics?source=${source.id}&hours=24`))
        .body as Diagnostics;
      expect(day.events).toBe(lastDay.events);
      expect(day.stream).toHaveLength(lastDay.events);
      expect(day.arrivals).toEqual({
        browser: lastDay.browser,
        server: lastDay.server,
        repeated: lastDay.repeated,
      });
      expect(day.states).toMatchObject({ blocked: lastDay.blocked, failed: lastDay.failed });
    },
  );

  it('are listed page by page without gaps or repeats', async () => {
    const source = meta();
    const all = (await list(source, 'hours=168&limit=100')).items;
    const paged: string[] = [];
    let cursor: string | null = '';
    while (cursor !== null) {
      const page: TrackedEvents = await list(source, `hours=168&limit=17&cursor=${cursor}`);
      paged.push(...page.items.map((item) => item.id));
      cursor = page.nextCursor;
    }
    expect(new Set(paged).size).toBe(paged.length);
    expect(paged.slice(0, 100)).toEqual(all.map((item) => item.id));
    const blocked = await list(source, 'hours=168&state=blocked&event=Purchase');
    expect(blocked.items.length).toBeGreaterThan(0);
    expect(blocked.items.every((e) => e.state === 'blocked' && e.name === 'Purchase')).toBe(true);
  });

  it('show an order only to people who may open orders', async () => {
    const staff = await signIn(app, 'owner@example.test');
    const source = (await listSources(staff)).find((item) => item.provider === 'firstParty');
    const bought = await staff.get(
      `${W}/tracking/events?source=${source?.id}&hours=168&event=Purchase&state=delivered`,
    );
    const path = `${W}/tracking/events/${bought.body.items[0].id}`;
    expect((await staff.get(path)).body.order).toMatchObject({
      orderNo: expect.stringMatching(/^AX-\d+$/),
    });
    const seenByMarketing = (await marketing.get(path)).body;
    expect(seenByMarketing.order).toBeNull();
    expect(JSON.stringify(seenByMarketing)).not.toMatch(/AX-\d{4}/);
  });
});

describe('consent', () => {
  it('gives each source only what the visitor allowed for it', async () => {
    for (const [answer, atOwn, atMeta] of [
      [YES, 'delivered', 'delivered'],
      [{ analytics: true, marketing: false }, 'delivered', 'blocked'],
      [{ analytics: false, marketing: true }, 'blocked', 'delivered'],
    ] as const) {
      const event = seen('ViewContent', {}, answer);
      expect(await send(visitor(answer), [event])).toEqual(['stored']);
      const kept = await find(event.id);
      expect(result(kept, own())?.state).toBe(atOwn);
      expect(result(kept, meta())?.state).toBe(atMeta);
    }
  });

  it('keeps nothing of a browser event without a yes, or with an outdated one', async () => {
    const before = await TrackingEvent.countDocuments();
    expect(await send(visitor(NO), [seen('PageView', {}, NO)])).toEqual(['refused']);
    // The moment itself was allowed, but the visitor has said no since.
    expect(await send(visitor(NO), [seen('PageView')])).toEqual(['refused']);
    // Allowed now, but not when it happened.
    expect(await send(visitor(), [seen('PageView', {}, NO)])).toEqual(['refused']);
    expect(await send(visitor(YES, 1), [seen('PageView')])).toEqual(['refused']);
    expect(await TrackingEvent.countDocuments()).toBe(before);
  });

  it.each([
    ['no', () => visitor(NO)],
    ['an outdated yes', () => visitor(YES, 1)],
    ['no answer', () => undefined],
  ])('a purchase after %s is ordered, and only the decision is kept', async (_, who) => {
    const answer = await buy(who());
    expect(answer.status).toBe(200);
    expect(answer.body.purchaseEvent).toBeNull();
    const row = (await list(meta(), 'state=blocked')).items[0];
    expect(row).toMatchObject({ name: 'Purchase', reason: 'consent', visit: null });
    const stored = await TrackingEvent.findById(row?.id).lean();
    expect(stored).toMatchObject({
      visit: null,
      orderId: null,
      valueMinor: null,
      items: [],
      consent: NO,
    });
    expect((await find(row?.eventId as string)).payload).toBeNull();
  });

  it('taking a yes back stops what is still waiting', async () => {
    await edit(meta(), { behaviour: 'fail' }).then((r) => expect(r.status).toBe(200));
    const who = visitor();
    const event = seen('AddToCart');
    await send(who, [event]);
    expect(result(await find(event.id), meta())?.state).toBe('queued');
    expect(await send({ ...who, ...NO }, [])).toEqual([]);
    const after = result(await find(event.id), meta());
    expect(after).toMatchObject({ state: 'blocked', reason: 'consent', canRetry: false });
    await skipWait();
    await dispatchDue();
    expect(result(await find(event.id), meta())?.attempts).toHaveLength(1);
  });
});

describe('a purchase', () => {
  it('joins the server and browser copies and counts once', async () => {
    const who = visitor();
    const { purchaseEvent, receiptToken } = (await buy(who)).body;
    expect(await send(who, [seen('Purchase', { id: purchaseEvent })])).toEqual(['joined']);
    // A reload of the receipt, twice.
    expect(await send(who, [seen('Purchase', { id: purchaseEvent })])).toEqual(['repeated']);
    expect(await send(who, [seen('Purchase', { id: purchaseEvent })])).toEqual(['repeated']);
    const event = await find(purchaseEvent);
    expect(event.arrivals.map((a) => [a.from, a.repeated])).toEqual([
      ['server', false],
      ['browser', false],
      ['browser', true],
      ['browser', true],
    ]);
    // By hand: 2 × 24.00. Shipping and tax are not merchandise.
    expect(event.payload).toMatchObject({
      value_minor: 4800,
      currency: 'USD',
      value_source: 'server order',
    });
    expect(event.deliveries).toHaveLength(2);
    expect(event.deliveries.every((d) => d.state === 'delivered' && d.attempts.length === 1)).toBe(
      true,
    );
    expect(event.order?.orderNo).toMatch(/^AX-/);
    // Nothing given to a source leads to the order, the receipt or the visitor.
    const given = JSON.stringify(event.payload);
    for (const secret of [event.order?.orderNo, event.order?.id, receiptToken, who.visit]) {
      expect(given).not.toContain(secret);
    }
  });

  it('repeats nothing when the same checkout is sent again', async () => {
    const key = id();
    const who = visitor();
    const first = (await buy(who, {}, key)).body;
    // Even with another privacy choice it is the same order.
    const again = await buy({ ...who, ...NO }, {}, key);
    expect(again.body).toEqual(first);
    expect(await TrackingEvent.countDocuments({ eventId: first.purchaseEvent })).toBe(1);
  });

  it('is only believed from the server', async () => {
    const before = await TrackingEvent.countDocuments();
    expect(await send(visitor(), [seen('Purchase')])).toEqual(['refused']);
    const { purchaseEvent } = (await buy(visitor())).body;
    // Somebody else's visit cannot join it.
    expect(await send(visitor(), [seen('Purchase', { id: purchaseEvent })])).toEqual(['refused']);
    expect(await TrackingEvent.countDocuments()).toBe(before + 1);
  });

  it('leaves no event when the payment is declined', async () => {
    const before = await TrackingEvent.countDocuments();
    expect((await buy(visitor(), { payment: 'decline' })).status).toBe(402);
    expect(await TrackingEvent.countDocuments()).toBe(before);
  });
});

describe('what the shop may send', () => {
  it('takes prices from the catalogue and refuses any from the browser', async () => {
    const event = seen('AddToCart');
    await send(visitor(), [event]);
    expect((await find(event.id)).payload).toMatchObject({ value_minor: 4800 });
    for (const extra of [{ value: 1 }, { valueMinor: 1 }, { currency: 'BDT' }, { orderId: 'x' }]) {
      await owner
        .post(`${SHOP}/events`)
        .send({ ...visitor(), events: [seen('AddToCart', extra)] })
        .expect(400);
    }
    await owner
      .post(`${SHOP}/events`)
      .send({ ...visitor(), events: [seen('Purchase', { value: 999_999 })] })
      .expect(400);
  });

  it('refuses unknown names, IDs, ages, products and oversized batches', async () => {
    for (const bad of [
      seen('Custom'),
      seen('PageView', { id: '<script>' }),
      seen('PageView', { age: -1 }),
      seen('PageView', { age: 86_400_000 }),
      seen('PageView', { page: '/shop/order/secret-token' }),
      seen('PageView', { url: 'https://example.test/?email=a@example.test' }),
    ]) {
      await owner
        .post(`${SHOP}/events`)
        .send({ ...visitor(), events: [bad] })
        .expect(400);
    }
    const many = Array.from({ length: 21 }, () => seen('PageView'));
    await owner
      .post(`${SHOP}/events`)
      .send({ ...visitor(), events: many })
      .expect(400);
    const unknown = seen('ViewContent', { items: [{ sku: 'NOT-HERE', quantity: 1 }] });
    expect(await send(visitor(), [unknown])).toEqual(['refused']);
  });

  it('needs a session, our own origin, a CSRF token and a private copy', async () => {
    const body = { ...visitor(), events: [seen('PageView')] };
    const post = (path = SHOP) => request(app).post(`/api/v1${path}/events`).type('json');
    await post().set('Origin', ORIGIN).send(body).expect(401);
    await post()
      .set({ Origin: 'https://evil.example', Cookie: owner.cookie })
      .send(body)
      .expect(403);
    await post().set({ Origin: ORIGIN, Cookie: owner.cookie }).send(body).expect(403);
    const before = await TrackingEvent.countDocuments();
    const shared = await openDemo(makeApp({ DEMO_MAX_COPIES: '0' }).app);
    await shared.post(`${SHOP}/events`).send(body).expect(403);
    await owner.post('/public/stores/tarnwood-dhaka/events').send(body).expect(404);
    expect(await TrackingEvent.countDocuments()).toBe(before);
  });

  it('is limited per address', async () => {
    const limited = makeApp({}, { eventLimit: 2 }).app;
    const user = await openDemo(limited);
    const statuses = [];
    for (let i = 0; i < 3; i += 1) {
      statuses.push((await user.post(`${SHOP}/events`).send({ ...visitor(), events: [] })).status);
    }
    expect(statuses).toEqual([200, 200, 429]);
  });

  it('stores one event when two copies arrive at the same moment', async () => {
    const who = visitor();
    const event = seen('AddToCart');
    const answers = await Promise.all(Array.from({ length: 5 }, () => send(who, [event])));
    expect(answers.flat().sort()).toEqual([
      'repeated',
      'repeated',
      'repeated',
      'repeated',
      'stored',
    ]);
    const kept = await find(event.id);
    expect(kept.arrivals).toHaveLength(5);
    expect(await EventDelivery.countDocuments({ eventId: event.id })).toBe(2);
    expect(result(kept, meta())?.attempts).toHaveLength(1);
  });

  it('stays in the visitor’s own workspace', async () => {
    const event = seen('PageView');
    await send(visitor(), [event]);
    const row = await TrackingEvent.findOne({ eventId: event.id }).lean();
    const other = await openDemo(app);
    await other.get(`${W}/tracking/events/${row?._id}`).expect(404);
    await other.get(`${W}/tracking/events?source=${meta().id}`).expect(404);
  });
});

describe('delivery', () => {
  it('opens no connection to anybody', async () => {
    const web = vi.spyOn(globalThis, 'fetch');
    const secure = vi.spyOn(https, 'request');
    const plain = vi.spyOn(http, 'request');
    await send(visitor(), [seen('PageView'), seen('ViewContent'), seen('AddToCart')]);
    await buy(visitor());
    await dispatchDue();
    expect(web).not.toHaveBeenCalled();
    expect(secure).not.toHaveBeenCalled();
    // The test itself talks to the app on this machine, and to nothing else.
    const hosts = plain.mock.calls.map(([to]) => {
      const { hostname, host } = to as { hostname?: string; host?: string };
      return hostname ?? host;
    });
    expect(new Set(hosts)).toEqual(new Set(['127.0.0.1']));
    vi.restoreAllMocks();
  });

  it('retries a failure once it is due, and succeeds', async () => {
    await edit(meta(), { behaviour: 'failOnce' });
    const event = seen('PageView');
    await send(visitor(), [event]);
    const waiting = result(await find(event.id), meta());
    expect(waiting).toMatchObject({ state: 'queued', attempts: [{ ok: false }], canRetry: false });
    expect(waiting?.nextInSeconds).toBeGreaterThan(10);
    await dispatchDue();
    expect(result(await find(event.id), meta())?.attempts).toHaveLength(1);
    await skipWait();
    // Two workers at once still make one try.
    await Promise.all([dispatchDue(), dispatchDue(), dispatchDue()]);
    expect(result(await find(event.id), meta())).toMatchObject({
      state: 'delivered',
      attempts: [{ ok: false }, { ok: true }],
      nextInSeconds: null,
    });
  });

  it('gives up after a fixed number of tries, then only a person can go on', async () => {
    await edit(meta(), { behaviour: 'fail' });
    const event = seen('PageView');
    await send(visitor(), [event]);
    for (let i = 1; i < MAX_ATTEMPTS + 2; i += 1) {
      await skipWait();
      await dispatchDue();
    }
    let failed = result(await find(event.id), meta());
    expect(failed).toMatchObject({ state: 'failed', canRetry: true });
    expect(failed?.attempts).toHaveLength(MAX_ATTEMPTS);
    const retry = (attempts: number, user = owner) =>
      user.post(`${W}/tracking/deliveries/${failed?.id}/retry`).send({ attempts });
    await retry(1).expect(409);
    for (let n = MAX_ATTEMPTS; n < MAX_ATTEMPTS_TOTAL; n += 1) {
      failed = result((await retry(n).expect(200)).body, meta());
      expect(failed).toMatchObject({ state: 'failed' });
    }
    expect(failed?.canRetry).toBe(false);
    await retry(MAX_ATTEMPTS_TOTAL).expect(409);
    expect(await AuditLog.countDocuments({ action: 'delivery.retried' })).toBe(
      MAX_ATTEMPTS_TOTAL - MAX_ATTEMPTS,
    );
  });

  it('a retry by hand works once the provider is back', async () => {
    const row = (await list(meta(), 'hours=168&state=failed')).items[0];
    const delivery = result(await find(row?.eventId as string), meta());
    const answer = await owner
      .post(`${W}/tracking/deliveries/${delivery?.id}/retry`)
      .send({ attempts: 4 })
      .expect(200);
    expect(result(answer.body, meta())).toMatchObject({ state: 'delivered' });
  });

  it('takes up a try that was interrupted', async () => {
    await edit(meta(), { behaviour: 'failOnce' });
    const event = seen('PageView');
    await send(visitor(), [event]);
    // Claimed by a worker that stopped before it could settle.
    await EventDelivery.updateOne(
      { eventId: event.id, sourceId: meta().id },
      { dueAt: new Date(Date.now() - 1), $inc: { claim: 1 } },
    );
    await dispatchDue();
    expect(result(await find(event.id), meta())?.state).toBe('delivered');
  });
});

describe('a source', () => {
  it('that is paused or has an event switched off sends nothing', async () => {
    expect((await edit(meta(), { events: ['Purchase'] })).status).toBe(200);
    const off = seen('PageView');
    await send(visitor(), [off]);
    expect(result(await find(off.id), meta())).toMatchObject({
      state: 'blocked',
      reason: 'eventOff',
      attempts: [],
    });
    sources = await listSources();
    await edit(meta(), { state: 'paused' });
    const paused = seen('AddToCart');
    await send(visitor(), [paused]);
    expect(result(await find(paused.id), meta())).toMatchObject({ reason: 'paused', attempts: [] });
    expect(result(await find(paused.id), own())?.state).toBe('delivered');
  });

  it('that is paused while something waits does not send it', async () => {
    await edit(meta(), { behaviour: 'failOnce' });
    const event = seen('PageView');
    await send(visitor(), [event]);
    sources = await listSources();
    await edit(meta(), { state: 'paused' });
    await skipWait();
    await dispatchDue();
    expect(result(await find(event.id), meta())).toMatchObject({
      state: 'blocked',
      reason: 'paused',
    });
  });

  it('can be added, but never with a script, a token or a weaker consent rule', async () => {
    const input = {
      store,
      provider: 'metaSimulator',
      name: 'Second simulator',
      events: ['Purchase'],
      consent: 'both',
      behaviour: 'accept',
    };
    const add = (change: object = {}) =>
      owner.post(`${W}/pixel-configs`).send({ ...input, ...change });
    for (const bad of [
      { script: 'alert(1)' },
      { accessToken: 'x' },
      { endpoint: 'https://example.test' },
      { provider: 'meta' },
      { events: [] },
      { events: ['Purchase', 'Purchase'] },
    ]) {
      await add(bad).expect(400);
    }
    const weak = await add({ consent: 'analytics' }).expect(400);
    expect(weak.body.error.fieldErrors[0].path).toBe('consent');
    await edit(meta(), { consent: 'analytics' }).then((r) => expect(r.status).toBe(400));
    await add({ store: 'tarnwood-dhaka' }).expect(409);
    const created = (await add().expect(200)).body as Source;
    expect(created).toMatchObject({
      publicId: expect.stringMatching(/^SIM-\d+$/),
      state: 'active',
      lastEventAt: null,
    });
    await add().expect(409);
    await add({ name: 'Fourth' }).expect(200);
    await add({ name: 'Fifth' }).expect(200);
    await add({ name: 'Sixth' }).expect(409);
  });

  it('refuses an edit based on an old version', async () => {
    expect((await edit(meta(), { name: 'New name' })).status).toBe(200);
    expect((await edit(meta(), { name: 'Other name' })).status).toBe(409);
  });

  it('can be checked with test events that never reach the funnel', async () => {
    const path = `${W}/tracking/funnel?source=${meta().id}&from=2026-11-17&to=2026-12-01`;
    const before = (await owner.get(path)).body as Funnel;
    const check = async (body: object) => {
      const { eventId } = (
        await owner.post(`${W}/pixel-configs/${meta().id}/test`).send(body).expect(200)
      ).body;
      return (await owner.get(`${W}/tracking/events/${eventId}`)).body as TrackedEventDetail;
    };
    const both = await check({ event: 'Purchase', consent: true, arrivals: 'both' });
    expect(both).toMatchObject({ test: true, arrivals: [{ from: 'server' }, { from: 'browser' }] });
    expect(both.deliveries).toMatchObject([{ state: 'delivered' }]);
    const twice = await check({ event: 'PageView', consent: true, arrivals: 'twice' });
    expect(twice.arrivals.map((a) => a.repeated)).toEqual([false, true]);
    const denied = await check({ event: 'PageView', consent: false, arrivals: 'twice' });
    expect(denied).toMatchObject({ payload: null, deliveries: [{ reason: 'consent' }] });
    const after = (await owner.get(path)).body as Funnel;
    expect(after).toEqual({ ...before, leftOut: { ...before.leftOut, tests: 3 } });
  });

  it('counts a live visit in the funnel once', async () => {
    const path = `${W}/tracking/funnel?source=${own().id}&from=2026-11-30&to=2026-11-30`;
    const before = (await owner.get(path)).body as Funnel;
    const who = visitor();
    await send(who, [
      seen('PageView'),
      seen('PageView', { page: 'cart' }),
      seen('AddToCart'),
      seen('InitiateCheckout'),
    ]);
    await buy(who);
    // Without a yes for visits it is not part of this funnel.
    const answer = { analytics: false, marketing: true };
    expect(await send(visitor(answer), [seen('PageView', {}, answer)])).toEqual(['stored']);
    const after = (await owner.get(path)).body as Funnel;
    expect(after.steps.map((step, i) => step.visits - (before.steps[i]?.visits ?? 0))).toEqual([
      1, 1, 1, 1, 1,
    ]);
    expect(after.purchases.valueMinor - before.purchases.valueMinor).toBe(4800);
  });
});
