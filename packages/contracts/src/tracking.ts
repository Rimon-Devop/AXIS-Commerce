import { z } from 'zod';
import {
  BEHAVIOURS,
  BLOCK_REASONS,
  CONSENT_CHOICES,
  CONSENT_RULES,
  DELIVERY_STATES,
  EVENT_NAMES,
  PROVIDERS,
} from '@axis/commerce-domain';
import {
  count,
  currency,
  cursor,
  day,
  instant,
  minor,
  objectId,
  pageLimit,
  period,
  rangeChecks,
  slug,
  text,
  version,
} from './common';
import { basket, consentAnswers, occurrenceId, visitInput } from './shop';

const eventName = z.enum(EVENT_NAMES);

// Tracking sources
const settings = {
  name: text(40),
  events: z
    .array(eventName)
    .min(1, 'Choose at least one event.')
    .max(EVENT_NAMES.length)
    .refine((names) => new Set(names).size === names.length, 'Choose each event once.'),
  consent: z.enum(CONSENT_RULES),
  behaviour: z.enum(BEHAVIOURS),
};
/** There is deliberately no field for a script, an address to call or an access token. */
export const createSourceInput = z
  .strictObject({ store: slug, provider: z.enum(PROVIDERS), ...settings })
  .refine((source) => CONSENT_CHOICES[source.provider].includes(source.consent), {
    path: ['consent'],
    message: 'This source needs a stricter consent rule.',
  });
export type CreateSource = z.infer<typeof createSourceInput>;
export const updateSourceInput = z.strictObject({
  version,
  ...settings,
  state: z.enum(['active', 'paused']),
});
export type UpdateSource = z.infer<typeof updateSourceInput>;

export const sourceSchema = z.object({
  id: z.string(),
  version,
  provider: z.enum(PROVIDERS),
  name: z.string(),
  /** Invented by AXIS. A public name for the source, not a key to anything. */
  publicId: z.string(),
  events: z.array(eventName),
  consent: z.enum(CONSENT_RULES),
  behaviour: z.enum(BEHAVIOURS),
  state: z.enum(['active', 'paused']),
  lastEventAt: instant.nullable(),
});
export type Source = z.infer<typeof sourceSchema>;
export const sourcesQuery = z.strictObject({ store: slug });
export const sourcesSchema = z.object({
  /** The only address events are taken from. */
  origin: z.string(),
  items: z.array(sourceSchema),
});
export type Sources = z.infer<typeof sourcesSchema>;

export const testEventInput = z.strictObject({
  event: eventName,
  /** What the invented visitor answered. */
  consent: z.boolean(),
  /** `twice` repeats the browser copy, as a reload would. */
  arrivals: z.enum(['browser', 'server', 'both', 'twice']),
});
export type TestEvent = z.infer<typeof testEventInput>;
export const testEventSchema = z.object({ eventId: z.string() });

// The event stream of one source
export const WINDOWS = ['1', '6', '24', '168'] as const;
const window = { source: objectId, hours: z.enum(WINDOWS).default('1') };

const row = z.object({
  id: z.string(),
  name: eventName,
  at: instant,
  browser: z.boolean(),
  server: z.boolean(),
  /** Copies that arrived again and were not counted. */
  repeats: count,
  state: z.enum(DELIVERY_STATES),
  reason: z.enum(BLOCK_REASONS).nullable(),
  /** Tries so far. A queued event with one or more waits for its next try. */
  attempts: count,
  /** Sent from AXIS to check a source. Never part of the funnel. */
  test: z.boolean(),
});
export type TrackedRow = z.infer<typeof row>;

export const diagnosticsQuery = z.strictObject(window);
export type DiagnosticsQuery = z.infer<typeof diagnosticsQuery>;
export const diagnosticsSchema = z.object({
  from: instant,
  to: instant,
  events: count,
  arrivals: z.object({ browser: count, server: count, repeated: count }),
  states: z.object({ queued: count, delivered: count, failed: count, blocked: count }),
  blocked: z.object({ consent: count, paused: count, eventOff: count }),
  /** Newest first. Holds the latest events when there are more than can be drawn. */
  stream: z.array(row),
});
export type Diagnostics = z.infer<typeof diagnosticsSchema>;

export const trackedEventsQuery = z.strictObject({
  ...window,
  event: eventName.optional(),
  state: z.enum(DELIVERY_STATES).optional(),
  limit: pageLimit,
  cursor,
});
export type TrackedEventsQuery = z.infer<typeof trackedEventsQuery>;
export const trackedEventsSchema = z.object({
  currency,
  items: z.array(
    row.extend({ eventId: z.string(), visit: z.string().nullable(), valueMinor: minor.nullable() }),
  ),
  nextCursor: z.string().nullable(),
});
export type TrackedEvents = z.infer<typeof trackedEventsSchema>;
export type TrackedEvent = TrackedEvents['items'][number];

export const trackedEventSchema = z.object({
  id: z.string(),
  name: eventName,
  eventId: z.string(),
  at: instant,
  timezone: z.string(),
  test: z.boolean(),
  consent: z.object({ analytics: z.boolean(), marketing: z.boolean() }),
  arrivals: z.array(
    z.object({ from: z.enum(['browser', 'server']), at: instant, repeated: z.boolean() }),
  ),
  /** Set for readers who may also see orders. */
  order: z.object({ id: z.string(), orderNo: z.string() }).nullable(),
  /** What a source is given. Null when the visitor said no, because nothing else is kept. */
  payload: z.record(z.string(), z.unknown()).nullable(),
  deliveries: z.array(
    z.object({
      id: z.string(),
      source: z.object({ id: z.string(), name: z.string(), provider: z.enum(PROVIDERS) }),
      state: z.enum(DELIVERY_STATES),
      reason: z.enum(BLOCK_REASONS).nullable(),
      attempts: z.array(z.object({ at: instant, ok: z.boolean(), answer: z.string() })),
      /** Until the next automatic try. */
      nextInSeconds: count.nullable(),
      canRetry: z.boolean(),
    }),
  ),
});
export type TrackedEventDetail = z.infer<typeof trackedEventSchema>;

/** The number of tries the person saw, so two people cannot both add one. */
export const retryInput = z.strictObject({ attempts: count });

export const funnelQuery = rangeChecks(z.strictObject({ source: objectId, from: day, to: day }));
export type FunnelQuery = z.infer<typeof funnelQuery>;
export const funnelSchema = z.object({
  currency,
  period,
  steps: z.array(z.object({ name: eventName, visits: count, events: count })),
  /** Merchandise after discounts, from the orders themselves. */
  purchases: z.object({ count, valueMinor: minor }),
  leftOut: z.object({
    consent: count,
    paused: count,
    eventOff: count,
    failed: count,
    queued: count,
    repeated: count,
    tests: count,
  }),
});
export type Funnel = z.infer<typeof funnelSchema>;

// What the shop sends
const occurrence = {
  id: occurrenceId,
  /** Milliseconds since it happened. The visitor's own clock is not trusted. */
  age: z.int().min(0).max(7_200_000),
  /** What was allowed at that moment. */
  ...consentAnswers,
};
export const SHOP_PAGES = ['catalog', 'product', 'cart', 'checkout', 'receipt', 'other'] as const;
/** Prices and order values are not accepted. The server adds its own. */
export const trackInput = z.strictObject({
  ...visitInput.shape,
  events: z
    .array(
      z.discriminatedUnion('name', [
        z.strictObject({ name: z.literal('PageView'), page: z.enum(SHOP_PAGES), ...occurrence }),
        z.strictObject({ name: z.literal('ViewContent'), items: basket, ...occurrence }),
        z.strictObject({ name: z.literal('AddToCart'), items: basket, ...occurrence }),
        z.strictObject({ name: z.literal('InitiateCheckout'), items: basket, ...occurrence }),
        z.strictObject({ name: z.literal('Purchase'), ...occurrence }),
      ]),
    )
    .max(20),
});
export type TrackInput = z.infer<typeof trackInput>;
export type ShopEvent = TrackInput['events'][number];
export const trackSchema = z.object({
  results: z.array(z.enum(['stored', 'joined', 'repeated', 'blocked', 'refused'])),
});
export type TrackResult = z.infer<typeof trackSchema>['results'][number];
