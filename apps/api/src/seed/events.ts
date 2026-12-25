import type { Types } from 'mongoose';
import {
  blockReason,
  EVENT_NAMES,
  NO_CONSENT,
  type Consent,
  type EventName,
} from '@axis/commerce-domain';
import type { SeedOrder } from './data';
import type { Row } from './ledger';

type Details = Omit<Row, '_id'>;

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
export const EVENT_DAYS = 14;

interface Input {
  workspaceId: Types.ObjectId;
  storeId: Types.ObjectId;
  /** Orders placed in the shop. Each one ends a visit. */
  orders: SeedOrder[];
  variants: { sku: string; priceMinor: number }[];
  currency: string;
  until: Date;
  /** Visits a day that end without an order, at least and at most. */
  browsing: [number, number];
  oid: (name: string) => Types.ObjectId;
  hex: (name: string) => string;
  rng: {
    int: (min: number, max: number) => number;
    pick: <T>(items: readonly T[]) => T;
    chance: (probability: number) => boolean;
  };
}
const YES = { analytics: true, marketing: true };

/** Two weeks of events, made by the same rules the running pipeline follows. */
export function buildEvents(input: Input) {
  const { workspaceId, storeId, currency, until, oid, hex, rng } = input;
  const key = storeId.toHexString();
  const shared = { workspaceId, storeId };
  const sources = [
    {
      _id: oid(`${key}:source:own`),
      provider: 'firstParty' as const,
      name: 'Shop visits',
      publicId: `AXIS-${parseInt(hex(`${key}:own`).slice(0, 5), 16)}`,
      consent: 'analytics' as const,
    },
    {
      _id: oid(`${key}:source:meta`),
      provider: 'metaSimulator' as const,
      name: 'Meta simulator',
      publicId: `SIM-${parseInt(hex(`${key}:meta`).slice(0, 8), 16)}`,
      consent: 'marketing' as const,
    },
  ].map((source) => ({
    ...source,
    ...shared,
    events: EVENT_NAMES,
    behaviour: 'accept',
    state: 'active' as const,
  }));

  const trackingEvents: Row[] = [];
  const deliveries: Row[] = [];
  // One bad hour around an order, so there are failures to look at.
  const troubled = input.orders.findLast(({ orderedAt }) => +orderedAt < +until - DAY);
  const outage = (troubled?.orderedAt ?? until).getTime() - 30 * MINUTE;
  const out = (at: Date) => at.getTime() >= outage && at.getTime() < outage + 60 * MINUTE;

  const record = (
    name: EventName,
    at: Date,
    visit: { id: string; consent: Consent },
    details: Details = {},
    from: ('browser' | 'server')[] = ['browser'],
  ) => {
    const no = trackingEvents.length;
    const { consent } = visit;
    const allowed = consent.analytics || consent.marketing;
    const repeats = from.filter((origin, i) => from.indexOf(origin) !== i).length;
    const common = {
      ...shared,
      name,
      eventId: hex(`${key}:event:${no}`).slice(0, 32),
      at,
      visit: allowed ? visit.id : null,
    };
    const trackingEventId = oid(`${key}:event:${no}`);
    trackingEvents.push({
      ...common,
      _id: trackingEventId,
      consent,
      arrivals: from.map((origin, i) => ({
        from: origin,
        at: new Date(at.getTime() + i * 400),
        repeated: from.indexOf(origin) !== i,
      })),
      repeats,
      ...(allowed ? details : {}),
    });
    for (const source of sources) {
      const reason = blockReason(source, { name, consent });
      const own = source.provider === 'firstParty';
      const failures = reason || own ? 0 : out(at) ? 4 : rng.chance(0.04) ? 1 : 0;
      const attempts = [0, 15, 75, 315].slice(0, Math.min(4, failures + 1)).map((wait, i) => ({
        at: new Date(at.getTime() + wait * 1000),
        ok: i >= failures,
        answer: own
          ? 'Stored in AXIS'
          : i >= failures
            ? 'Accepted by the simulator'
            : 'Timed out (simulated)',
      }));
      deliveries.push({
        ...common,
        _id: oid(`${key}:delivery:${no}:${source.provider}`),
        sourceId: source._id,
        trackingEventId,
        state: reason ? 'blocked' : failures === 4 ? 'failed' : 'delivered',
        reason,
        attempts: reason ? [] : attempts,
      });
    }
  };

  let visits = 0;
  const visit = (consent: Consent) => {
    visits += 1;
    return { id: hex(`${key}:visit:${visits}`).slice(0, 16), consent };
  };
  const money = (valueMinor: number) => ({ currency, valueMinor });
  const goods = (sku: string, priceMinor: number, quantity: number) => ({
    items: [{ sku, quantity }],
    ...money(priceMinor * quantity),
  });
  /** Looks at products and stops after `depth`: 0 catalogue, 1 product, 2 cart, 3 checkout. */
  const browse = (
    who: ReturnType<typeof visit>,
    end: Date,
    depth: number,
    lines: { sku: string; priceMinor: number; quantity: number }[],
  ) => {
    const steps: [EventName, Details][] = [['PageView', { page: 'catalog' }]];
    if (depth >= 1) {
      for (const { sku, priceMinor, quantity } of lines) {
        steps.push(['PageView', { page: 'product' }]);
        steps.push(['ViewContent', goods(sku, priceMinor, 1)]);
        if (depth >= 2) steps.push(['AddToCart', goods(sku, priceMinor, quantity)]);
      }
    }
    if (depth >= 3) {
      steps.push(['PageView', { page: 'checkout' }]);
      const value = lines.reduce((sum, line) => sum + line.priceMinor * line.quantity, 0);
      const items = lines.map(({ sku, quantity }) => ({ sku, quantity }));
      steps.push(['InitiateCheckout', { items, ...money(value) }]);
    }
    const gaps = steps.map(([name], i) =>
      // Opening a page and what it shows happen in the same moment.
      i === 0 || name === 'ViewContent' || name === 'InitiateCheckout' ? 0 : rng.int(15, 70) * 1000,
    );
    let at = end.getTime() - gaps.reduce((sum, gap) => sum + gap, 20_000);
    steps.forEach(([name, details], i) => {
      at += gaps[i] ?? 0;
      record(name, new Date(at), who, details);
    });
  };
  const answer = (): Consent => {
    const roll = rng.int(1, 100);
    if (roll <= 64) return YES;
    if (roll <= 74) return { analytics: true, marketing: false };
    return roll <= 78 ? { analytics: false, marketing: true } : NO_CONSENT;
  };

  const since = until.getTime() - EVENT_DAYS * DAY;
  for (const order of input.orders) {
    if (order.orderedAt.getTime() - 20 * MINUTE < since) continue;
    const consent = answer();
    const who = visit(consent);
    const lines = order.items.map((item) => ({
      sku: item.sku,
      priceMinor: item.unitPriceMinor,
      quantity: item.quantity,
    }));
    const yes = consent.analytics || consent.marketing;
    if (yes) browse(who, order.orderedAt, 3, lines);
    record(
      'Purchase',
      order.orderedAt,
      who,
      {
        orderId: order._id,
        items: order.items.map(({ sku, quantity }) => ({ sku, quantity })),
        ...money(order.merchandiseMinor - order.discountMinor),
      },
      yes ? ['server', 'browser', ...(rng.chance(0.12) ? (['browser'] as const) : [])] : ['server'],
    );
    if (yes) {
      record('PageView', new Date(order.orderedAt.getTime() + 900), who, { page: 'receipt' });
    }
  }
  // A visitor who says no sends nothing, so only the others appear here.
  const some = () => {
    const { sku, priceMinor } = rng.pick(input.variants);
    return [{ sku, priceMinor, quantity: rng.pick([1, 1, 2]) }];
  };
  for (let day = 0; day < EVENT_DAYS; day += 1) {
    for (let n = rng.int(...input.browsing); n > 0; n -= 1) {
      const end = since + day * DAY + rng.int(30, 1439) * MINUTE;
      const consent = rng.chance(0.8) ? YES : { analytics: true, marketing: false };
      browse(visit(consent), new Date(end), rng.pick([0, 0, 0, 1, 1, 1, 2, 3]), some());
    }
  }
  // The last hour is never empty.
  for (const [ago, depth] of [
    [47, 2],
    [31, 0],
    [18, 3],
    [6, 1],
  ] as const) {
    browse(visit(YES), new Date(until.getTime() - ago * MINUTE), depth, some());
  }
  return { sources, trackingEvents, deliveries };
}
