import type { PipelineStage } from 'mongoose';
import {
  EVENT_NAMES,
  funnel,
  MAX_ATTEMPTS_TOTAL,
  utcRange,
  type BlockReason,
  type Currency,
  type DeliveryState,
  type EventName,
} from '@axis/commerce-domain';
import type {
  Diagnostics,
  DiagnosticsQuery,
  Funnel,
  FunnelQuery,
  TrackedEventDetail,
  TrackedEvents,
  TrackedEventsQuery,
} from '@axis/contracts';
import { audit, runOnce, stale } from '../db/command';
import type { EventDeliveryDoc, TrackingEventDoc } from '../db/models';
import type { WorkspaceScope } from '../db/scope';
import { HttpError, notFound } from '../http/errors';
import { dispatch } from './dispatch';
import { afterCursor, encodeCursor } from './shared';
import { requireSource } from './sources';
import { sourcesOf } from './tracking';

const DRAWN = 300;
const NEWEST = { $sort: { at: -1, _id: -1 } } as const;
type Joined = EventDeliveryDoc & { event: TrackingEventDoc };

/** The last hours of one source. In demo data they end at its latest event. */
async function openWindow(scope: WorkspaceScope, query: { source: string; hours: string }) {
  const { source, store } = await requireSource(scope, query.source);
  const [last] = await scope.find(
    'EventDelivery',
    { sourceId: source._id },
    { sort: { at: -1, _id: -1 }, limit: 1 },
  );
  const to = new Date(Math.max(scope.now().getTime(), last?.at.getTime() ?? 0));
  const from = new Date(to.getTime() - Number(query.hours) * 3_600_000);
  return { store, from, to, filter: { sourceId: source._id, at: { $gte: from, $lte: to } } };
}

const describe = ({ event, ...delivery }: Joined) => ({
  id: String(event._id),
  name: delivery.name,
  at: delivery.at.toISOString(),
  browser: event.arrivals.some(({ from }) => from === 'browser'),
  server: event.arrivals.some(({ from }) => from === 'server'),
  repeats: event.repeats,
  state: delivery.state,
  reason: delivery.reason ?? null,
  attempts: delivery.attempts.length,
  test: delivery.test,
});

const sumIf = (condition: object) => ({ $sum: { $cond: [condition, 1, 0] } });
const cameFrom = (from: string) => sumIf({ $in: [from, '$event.arrivals.from'] });

export async function getDiagnostics(
  scope: WorkspaceScope,
  query: DiagnosticsQuery,
): Promise<Diagnostics> {
  const { from, to, filter } = await openWindow(scope, query);
  const event = scope.join('TrackingEvent', 'trackingEventId', 'event');
  const [groups, stream] = await Promise.all([
    scope.aggregate<{
      _id: { state: DeliveryState; reason: BlockReason | null };
      events: number;
      browser: number;
      server: number;
      repeated: number;
    }>('EventDelivery', filter, [
      ...event,
      {
        $group: {
          _id: { state: '$state', reason: '$reason' },
          events: { $sum: 1 },
          browser: cameFrom('browser'),
          server: cameFrom('server'),
          repeated: { $sum: '$event.repeats' },
        },
      },
    ]),
    scope.aggregate<Joined>('EventDelivery', filter, [NEWEST, { $limit: DRAWN }, ...event, NEWEST]),
  ]);
  const add = (
    field: 'events' | 'browser' | 'server' | 'repeated',
    match: Partial<(typeof groups)[number]['_id']> = {},
  ) =>
    groups
      .filter(({ _id }) => Object.entries(match).every(([k, v]) => _id[k as 'state'] === v))
      .reduce((sum, group) => sum + group[field], 0);
  return {
    from: from.toISOString(),
    to: to.toISOString(),
    events: add('events'),
    arrivals: { browser: add('browser'), server: add('server'), repeated: add('repeated') },
    states: {
      queued: add('events', { state: 'queued' }),
      delivered: add('events', { state: 'delivered' }),
      failed: add('events', { state: 'failed' }),
      blocked: add('events', { state: 'blocked' }),
    },
    blocked: {
      consent: add('events', { reason: 'consent' }),
      paused: add('events', { reason: 'paused' }),
      eventOff: add('events', { reason: 'eventOff' }),
    },
    stream: stream.map(describe),
  };
}

export async function listEvents(
  scope: WorkspaceScope,
  query: TrackedEventsQuery,
): Promise<TrackedEvents> {
  const { store, filter } = await openWindow(scope, query);
  const { event: name, state } = query;
  const rows = await scope.aggregate<Joined>(
    'EventDelivery',
    { ...filter, ...(name ? { name } : {}), ...(state ? { state } : {}) },
    [
      ...afterCursor(query.cursor, 'at'),
      NEWEST,
      { $limit: query.limit + 1 },
      ...scope.join('TrackingEvent', 'trackingEventId', 'event'),
      NEWEST,
    ],
  );
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    currency: store.currency as Currency,
    items: page.map((row) => ({
      ...describe(row),
      eventId: row.eventId,
      visit: row.event.visit?.slice(0, 6) ?? null,
      valueMinor: row.event.valueMinor ?? null,
    })),
    nextCursor: rows.length > query.limit && last ? encodeCursor(last.at, last._id) : null,
  };
}

/** Everything a source would be given. No person, address, link or order number. */
function payloadOf(event: TrackingEventDoc) {
  if (!event.consent.analytics && !event.consent.marketing) return null;
  return {
    event_name: event.name,
    event_id: event.eventId,
    event_time: event.at.toISOString(),
    mode: 'simulated',
    ...(event.test ? { test: true } : {}),
    action_source: 'website',
    consent: { analytics: event.consent.analytics, marketing: event.consent.marketing },
    ...(event.page ? { page: event.page } : {}),
    ...(event.valueMinor === null || event.valueMinor === undefined
      ? {}
      : {
          currency: event.currency,
          value_minor: event.valueMinor,
          value_source: event.orderId ? 'server order' : 'server catalogue',
        }),
    ...(event.items.length
      ? { contents: event.items.map(({ sku, quantity }) => ({ id: sku, quantity })) }
      : {}),
  };
}

export async function getEvent(scope: WorkspaceScope, id: string): Promise<TrackedEventDetail> {
  const event = await scope.findOne('TrackingEvent', { _id: id });
  const store = event && (await scope.findOne('Store', { _id: event.storeId }));
  if (!store) throw notFound('Event not found.');
  const [deliveries, sources, order] = await Promise.all([
    scope.find('EventDelivery', { trackingEventId: event._id }),
    sourcesOf(scope, store),
    event.orderId && scope.permissions.has('orders:read')
      ? scope.findOne('Order', { _id: event.orderId })
      : null,
  ]);
  return {
    id: String(event._id),
    name: event.name,
    eventId: event.eventId,
    at: event.at.toISOString(),
    timezone: store.timezone,
    test: event.test,
    consent: event.consent,
    arrivals: event.arrivals.map(({ from, at, repeated }) => ({
      from,
      at: at.toISOString(),
      repeated,
    })),
    order: order && { id: String(order._id), orderNo: order.orderNo },
    payload: payloadOf(event),
    deliveries: sources.flatMap((source) => {
      const delivery = deliveries.find((item) => item.sourceId.equals(source._id));
      if (!delivery) return [];
      const { state, reason, attempts, dueAt } = delivery;
      const wait = dueAt ? Math.ceil((dueAt.getTime() - Date.now()) / 1000) : null;
      return [
        {
          id: String(delivery._id),
          source: { id: String(source._id), name: source.name, provider: source.provider },
          state,
          reason: reason ?? null,
          attempts: attempts.map(({ at, ok, answer }) => ({ at: at.toISOString(), ok, answer })),
          nextInSeconds: wait === null ? null : Math.max(0, wait),
          canRetry: canRetry(delivery),
        },
      ];
    }),
  };
}

const canRetry = ({ state, attempts }: Pick<EventDeliveryDoc, 'state' | 'attempts'>) =>
  state === 'failed' && attempts.length < MAX_ATTEMPTS_TOTAL;

/** One more try after the automatic ones ran out. */
export async function retryDelivery(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: { attempts: number },
): Promise<TrackedEventDetail> {
  const eventId = await runOnce(scope, key, `delivery.retry:${id}`, input, async (tx) => {
    const delivery = await scope.findOne('EventDelivery', { _id: id }, tx);
    if (!delivery) throw notFound('Delivery not found.');
    if (delivery.attempts.length !== input.attempts) throw stale();
    if (!canRetry(delivery)) {
      throw new HttpError(409, 'INVALID_TRANSITION', 'Only a failed delivery can be tried again.');
    }
    const again = { state: 'queued', dueAt: new Date() };
    await scope.update('EventDelivery', { _id: delivery._id }, { $set: again }, tx);
    await audit(scope, tx, {
      action: 'delivery.retried',
      resourceType: 'source',
      resourceId: delivery.sourceId,
      summary: `Delivery of ${delivery.name} tried again`,
    });
    return String(delivery.trackingEventId);
  });
  await dispatch(scope, { _id: id });
  return getEvent(scope, eventId);
}

/** Visits that got each event delivered to one source. Blocked and test events never count. */
export async function getFunnel(scope: WorkspaceScope, query: FunnelQuery): Promise<Funnel> {
  const { source, store } = await requireSource(scope, query.source);
  const { start, end } = utcRange(query.from, query.to, store.timezone);
  const range = { sourceId: source._id, at: { $gte: start, $lt: end } };
  const counted = { ...range, test: false, state: 'delivered' };
  const step: PipelineStage = {
    $group: {
      _id: '$visit',
      furthest: { $max: { $indexOfArray: [[...EVENT_NAMES], '$name'] } },
    },
  };
  const event = scope.join('TrackingEvent', 'trackingEventId', 'event');
  const [visits, events, [bought], states, [repeats]] = await Promise.all([
    scope.aggregate<{ _id: number; n: number }>('EventDelivery', counted, [
      step,
      { $group: { _id: '$furthest', n: { $sum: 1 } } },
    ]),
    scope.aggregate<{ _id: EventName; n: number }>('EventDelivery', counted, [
      { $group: { _id: '$name', n: { $sum: 1 } } },
    ]),
    scope.aggregate<{ n: number; value: number }>(
      'EventDelivery',
      { ...counted, name: 'Purchase' },
      [...event, { $group: { _id: null, n: { $sum: 1 }, value: { $sum: '$event.valueMinor' } } }],
    ),
    scope.aggregate<{
      _id: { test: boolean; state: DeliveryState; reason: BlockReason | null };
      n: number;
    }>('EventDelivery', range, [
      {
        $group: { _id: { test: '$test', state: '$state', reason: '$reason' }, n: { $sum: 1 } },
      },
    ]),
    scope.aggregate<{ n: number }>('EventDelivery', { ...range, test: false }, [
      ...event,
      { $group: { _id: null, n: { $sum: '$event.repeats' } } },
    ]),
  ]);
  const reached = funnel(EVENT_NAMES.map((_, i) => visits.find((v) => v._id === i)?.n ?? 0));
  const left = (match: (id: (typeof states)[number]['_id']) => boolean) =>
    states.filter(({ _id }) => match(_id)).reduce((sum, { n }) => sum + n, 0);
  const real = (field: 'state' | 'reason', value: string) =>
    left((id) => !id.test && id[field] === value);
  return {
    currency: store.currency as Currency,
    period: { from: query.from, to: query.to },
    steps: EVENT_NAMES.map((name, i) => ({
      name,
      visits: reached[i] ?? 0,
      events: events.find((row) => row._id === name)?.n ?? 0,
    })),
    purchases: { count: bought?.n ?? 0, valueMinor: bought?.value ?? 0 },
    leftOut: {
      consent: real('reason', 'consent'),
      paused: real('reason', 'paused'),
      eventOff: real('reason', 'eventOff'),
      failed: real('state', 'failed'),
      queued: real('state', 'queued'),
      repeated: repeats?.n ?? 0,
      tests: left((id) => id.test),
    },
  };
}
