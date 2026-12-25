import { createHash, createHmac, randomUUID } from 'node:crypto';
import mongoose, { type ClientSession, type Types } from 'mongoose';
import {
  blockReason,
  CONSENT_VERSION,
  NO_CONSENT,
  type Consent,
  type EventName,
} from '@axis/commerce-domain';
import type { ShopEvent, TrackInput, TrackResult, VisitInput } from '@axis/contracts';
import { transact } from '../db/command';
import type { StoreDoc, TrackingEventDoc, TrackingSourceDoc } from '../db/models';
import type { WorkspaceScope } from '../db/scope';
import { HttpError } from '../http/errors';
import { dispatch } from './dispatch';

const { trusted } = mongoose;
const KEPT_ARRIVALS = 10;
/** Events one private demo copy holds, so nobody can fill the database. */
export const DEMO_EVENT_LIMIT = 3000;

/** Only a choice about the purposes as they are worded now counts as a yes. */
const consentOf = (input: VisitInput | undefined): Consent =>
  input?.version === CONSENT_VERSION
    ? { analytics: input.analytics, marketing: input.marketing }
    : NO_CONSENT;

/** Visits can be told apart, but not found again from what is stored. */
const visitName = (scope: WorkspaceScope, visit: string) =>
  createHash('sha256').update(`${scope.workspaceId}:${visit}`).digest('hex').slice(0, 16);

export const sourcesOf = (scope: WorkspaceScope, store: StoreDoc, tx?: ClientSession) =>
  scope.find('TrackingSource', { storeId: store._id }, { sort: { _id: 1 }, ...(tx ? { tx } : {}) });

export interface Arrival {
  name: EventName;
  eventId: string;
  from: 'browser' | 'server';
  at: Date;
  consent: Consent;
  visit: string | null;
  test?: boolean;
  details?: Partial<Pick<TrackingEventDoc, 'page' | 'currency' | 'valueMinor'>> & {
    items?: { sku: string; quantity: number }[];
    orderId?: Types.ObjectId;
  };
}

/**
 * Records one arriving copy. The first makes the event and decides for each
 * source. Later copies only join it, so nothing is counted or sent twice.
 */
export async function recordArrival(
  scope: WorkspaceScope,
  tx: ClientSession,
  store: StoreDoc,
  sources: TrackingSourceDoc[],
  arrival: Arrival,
): Promise<TrackResult> {
  const { name, eventId, from, at, consent, test = false } = arrival;
  if (!sources.length) return 'refused';
  const allowed = consent.analytics || consent.marketing;
  const visit = allowed ? arrival.visit : null;
  const known = await scope.findOne('TrackingEvent', { storeId: store._id, name, eventId }, tx);
  if (known) {
    if (known.visit !== visit) return 'refused';
    const repeated = known.arrivals.some((earlier) => earlier.from === from);
    await scope.update(
      'TrackingEvent',
      { _id: known._id },
      {
        ...(repeated && known.arrivals.length >= KEPT_ARRIVALS
          ? {}
          : { $set: { arrivals: [...known.arrivals, { from, at, repeated }] } }),
        $inc: { repeats: repeated ? 1 : 0 },
      },
      tx,
    );
    return repeated ? 'repeated' : 'joined';
  }
  // Only the server knows whether something was bought.
  if (name === 'Purchase' && from === 'browser' && !test) return 'refused';
  const decisions = sources.map((source) => ({
    source,
    reason: blockReason(source, { name, consent }),
  }));
  const [trackingEventId] = await scope.insert(
    'TrackingEvent',
    [
      {
        storeId: store._id,
        name,
        eventId,
        at,
        test,
        consent,
        arrivals: [{ from, at, repeated: false }],
        visit,
        ...(allowed ? arrival.details : {}),
      },
    ],
    tx,
  );
  await scope.insert(
    'EventDelivery',
    decisions.map(({ source, reason }) => {
      const shared = { storeId: store._id, sourceId: source._id, trackingEventId };
      const row = { ...shared, name, eventId, at, test, visit };
      if (reason) return { ...row, state: 'blocked', reason };
      // The own stream is this database, so there is nothing left to send.
      return source.provider === 'firstParty'
        ? { ...row, state: 'delivered', attempts: [{ at, ok: true, answer: 'Stored in AXIS' }] }
        : { ...row, state: 'queued', dueAt: new Date() };
    }),
    tx,
  );
  return decisions.every(({ reason }) => reason) ? 'blocked' : 'stored';
}

/** Adds catalogue prices to what the browser names. Null when something is not sold here. */
async function describe(scope: WorkspaceScope, store: StoreDoc, events: ShopEvent[]) {
  const skus = events.flatMap((event) => ('items' in event ? event.items : [])).map((i) => i.sku);
  const variants = skus.length
    ? await scope.find('Variant', {
        storeId: store._id,
        sku: trusted({ $in: skus }),
        status: 'active',
      })
    : [];
  const prices = new Map(variants.map((variant) => [variant.sku, variant.priceMinor]));
  return (event: ShopEvent): Arrival['details'] | null => {
    if (event.name === 'PageView') return { page: event.page };
    if (event.name === 'Purchase') return {};
    if (event.items.some(({ sku }) => !prices.has(sku))) return null;
    return {
      items: event.items,
      currency: store.currency,
      valueMinor: event.items.reduce((sum, i) => sum + (prices.get(i.sku) ?? 0) * i.quantity, 0),
    };
  };
}

/** A yes that was taken back also stops what is still waiting to be sent. */
async function withdraw(
  scope: WorkspaceScope,
  tx: ClientSession,
  sources: TrackingSourceDoc[],
  visit: string,
  consent: Consent,
) {
  const open = { visit, state: trusted({ $in: ['queued', 'failed'] }) };
  for (const delivery of await scope.find('EventDelivery', open, { tx })) {
    const source = sources.find((item) => item._id.equals(delivery.sourceId));
    if (!source || blockReason(source, { name: delivery.name, consent }) !== 'consent') continue;
    const stop = { state: 'blocked', reason: 'consent', dueAt: null };
    await scope.update('EventDelivery', { _id: delivery._id }, { $set: stop }, tx);
  }
}

/** Takes what the shop's own page reports. Nothing in it is trusted beyond "this was seen". */
export async function trackVisit(
  scope: WorkspaceScope,
  store: StoreDoc,
  input: TrackInput,
): Promise<{ results: TrackResult[] }> {
  const now = consentOf(input);
  const visit = visitName(scope, input.visit);
  if (
    input.events.length &&
    scope.workspace.demoCopy &&
    (await scope.count('TrackingEvent', {})) + input.events.length > DEMO_EVENT_LIMIT
  ) {
    throw new HttpError(429, 'DEMO_LIMIT', 'This demo copy has reached its limit of events.');
  }
  const detailsOf = await describe(scope, store, input.events);
  const clock = scope.eventTime().getTime();
  const results = await transact(async (tx) => {
    const sources = await sourcesOf(scope, store, tx);
    await withdraw(scope, tx, sources, visit, now);
    const done: TrackResult[] = [];
    for (const event of input.events) {
      const consent = {
        analytics: now.analytics && event.analytics,
        marketing: now.marketing && event.marketing,
      };
      const details = detailsOf(event);
      // The page never sends without a yes. If something else does, nothing is kept.
      if (!details || !(consent.analytics || consent.marketing)) {
        done.push('refused');
        continue;
      }
      const { name, id: eventId } = event;
      const at = new Date(clock - event.age);
      const arrival = { name, eventId, from: 'browser', at, consent, visit, details } as const;
      done.push(await recordArrival(scope, tx, store, sources, arrival));
    }
    return done;
  });
  await dispatch(scope, { visit });
  return { results };
}

const purchaseId = (secret: string, orderId: unknown) =>
  createHmac('sha256', secret).update(`purchase:${orderId}`).digest('hex').slice(0, 32);

/** The server's copy of a purchase, saved together with the order it describes. */
export async function recordPurchase(
  scope: WorkspaceScope,
  tx: ClientSession,
  store: StoreDoc,
  orderId: Types.ObjectId,
  tracking: VisitInput | undefined,
  secret: string,
): Promise<void> {
  const order = await scope.findOne('Order', { _id: orderId }, tx);
  if (!order) throw new Error('The order of this purchase is missing');
  const consent = consentOf(tracking);
  const allowed = consent.analytics || consent.marketing;
  await recordArrival(scope, tx, store, await sourcesOf(scope, store, tx), {
    name: 'Purchase',
    // Without a yes the ID is random, so the entry does not lead to the order.
    eventId: allowed ? purchaseId(secret, orderId) : randomUUID(),
    from: 'server',
    at: scope.eventTime(),
    consent,
    visit: tracking ? visitName(scope, tracking.visit) : null,
    details: {
      orderId,
      items: order.items.map(({ sku, quantity }) => ({ sku, quantity })),
      currency: order.currency,
      valueMinor: order.merchandiseMinor - order.discountMinor,
    },
  });
}

/** Sends a new purchase and names it for the browser. Null without consent. */
export async function announcePurchase(
  scope: WorkspaceScope,
  store: StoreDoc,
  orderId: string,
  secret: string,
): Promise<string | null> {
  const eventId = purchaseId(secret, orderId);
  const event = await scope.findOne('TrackingEvent', {
    storeId: store._id,
    name: 'Purchase',
    eventId,
  });
  if (!event) return null;
  await dispatch(scope, { trackingEventId: event._id });
  return eventId;
}
