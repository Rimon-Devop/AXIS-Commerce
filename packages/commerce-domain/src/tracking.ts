/** What the shop can report, in the order a visit goes through it. */
export const EVENT_NAMES = [
  'PageView',
  'ViewContent',
  'AddToCart',
  'InitiateCheckout',
  'Purchase',
] as const;
export type EventName = (typeof EVENT_NAMES)[number];

/** Raise it when the purposes change, so everybody is asked again. */
export const CONSENT_VERSION = 2;
export interface Consent {
  analytics: boolean;
  marketing: boolean;
}
export const NO_CONSENT: Consent = { analytics: false, marketing: false };

export const PROVIDERS = ['firstParty', 'metaSimulator'] as const;
export type Provider = (typeof PROVIDERS)[number];

export const CONSENT_RULES = ['analytics', 'marketing', 'both'] as const;
export type ConsentRule = (typeof CONSENT_RULES)[number];
/** A source can ask for more than its purpose needs, never for less. */
export const CONSENT_CHOICES: Record<Provider, readonly ConsentRule[]> = {
  firstParty: ['analytics', 'both'],
  metaSimulator: ['marketing', 'both'],
};

/** How a simulated provider answers, so failures can be seen without a real one. */
export const BEHAVIOURS = ['accept', 'failOnce', 'fail'] as const;
export type Behaviour = (typeof BEHAVIOURS)[number];

export const DELIVERY_STATES = ['queued', 'delivered', 'failed', 'blocked'] as const;
export type DeliveryState = (typeof DELIVERY_STATES)[number];
export const BLOCK_REASONS = ['consent', 'paused', 'eventOff'] as const;
export type BlockReason = (typeof BLOCK_REASONS)[number];

const allows = (rule: ConsentRule, { analytics, marketing }: Consent) =>
  (rule === 'marketing' || analytics) && (rule === 'analytics' || marketing);

/** Why a source must not get an event, or null when it may. Consent comes first. */
export function blockReason(
  source: { state: 'active' | 'paused'; consent: ConsentRule; events: readonly EventName[] },
  event: { name: EventName; consent: Consent },
): BlockReason | null {
  if (!allows(source.consent, event.consent)) return 'consent';
  if (source.state === 'paused') return 'paused';
  return source.events.includes(event.name) ? null : 'eventOff';
}

/** Automatic attempts for one delivery. After that a person has to decide. */
export const MAX_ATTEMPTS = 4;
/** With every retry by hand included. */
export const MAX_ATTEMPTS_TOTAL = 10;

/** 15 seconds, 1 minute, 4 minutes, each up to a fifth longer so retries spread out. */
export function retryDelay(attempts: number, spread: number): number {
  return Math.round(15_000 * 4 ** (attempts - 1) * (1 + spread * 0.2));
}

/** Visits that got as far as each step or further. `furthest[i]` stopped at step `i`. */
export function funnel(furthest: readonly number[]): number[] {
  return furthest.map((_, step) => furthest.slice(step).reduce((sum, n) => sum + n, 0));
}
