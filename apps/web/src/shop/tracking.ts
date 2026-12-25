import { useEffect, useRef } from 'react';
import { CONSENT_VERSION, type Consent, type EventName } from '@axis/commerce-domain';
import type { ShopEvent, TrackInput, VisitInput } from '@axis/contracts';
import { ApiError, loadSession, post, queryClient, SESSION_KEY } from '../api';
import { load, parse, useStored, write } from './storage';

/**
 * The only thing in the shop that reports what a visitor does. It has a fixed
 * list of events, sends them to AXIS alone, and does nothing without a yes.
 */

const CONSENT = 'shop-consent';
interface Decision extends Consent {
  version: number;
  decidedAt: string;
}
function clean(value: unknown): Decision | null {
  const consent = value as Partial<Decision> | null;
  return consent?.version === CONSENT_VERSION &&
    typeof consent.analytics === 'boolean' &&
    typeof consent.marketing === 'boolean'
    ? (consent as Decision)
    : null;
}
/** Null until the visitor decides, which counts as no. */
export const currentConsent = () => clean(load(CONSENT));
export const useConsent = () => clean(parse(useStored(CONSENT)));
const allowed = (consent: Consent | null) => !!consent && (consent.analytics || consent.marketing);

// One visit lasts as long as the tab. Its name is random and says nothing about the person.
type Waiting = Partial<ShopEvent> & { name: EventName; id: string; at: number } & Consent;
interface Visit {
  id: string;
  waiting: Waiting[];
}
const MAX_WAITING = 60;
const BATCH = 20;
const MAX_AGE = 7_200_000;
const keyOf = (store: string) => `shop-visit:${store}`;
const memory = new Map<string, string>();

function readVisit(store: string): Visit | null {
  let text = memory.get(keyOf(store)) ?? null;
  try {
    text = sessionStorage.getItem(keyOf(store)) ?? text;
  } catch {
    // The copy in memory still serves this visit.
  }
  const visit = parse(text) as Partial<Visit> | null;
  return typeof visit?.id === 'string' && Array.isArray(visit.waiting) ? (visit as Visit) : null;
}
function saveVisit(store: string, visit: Visit | null): void {
  const text = visit && JSON.stringify(visit);
  if (text) memory.set(keyOf(store), text);
  else memory.delete(keyOf(store));
  try {
    if (text) sessionStorage.setItem(keyOf(store), text);
    else sessionStorage.removeItem(keyOf(store));
  } catch {
    // As above.
  }
}

/** Events only go to a copy of the visitor's own. Until there is one they wait in this tab. */
async function hasOwnCopy(): Promise<boolean> {
  const session = await queryClient.fetchQuery({
    queryKey: SESSION_KEY,
    queryFn: loadSession,
    staleTime: Infinity,
  });
  return !!session && session.demo !== 'shared';
}
const report = (store: string, body: TrackInput) =>
  post(`/public/stores/${encodeURIComponent(store)}/events`, body);

async function send(store: string): Promise<void> {
  if (!readVisit(store)?.waiting.length || !(await hasOwnCopy())) return;
  for (;;) {
    const visit = readVisit(store);
    const consent = currentConsent();
    const batch = visit?.waiting.slice(0, BATCH) ?? [];
    if (!visit || !consent || !allowed(consent) || !batch.length) return;
    const { analytics, marketing, version } = consent;
    const now = Date.now();
    try {
      await report(store, {
        visit: visit.id,
        version,
        analytics,
        marketing,
        events: batch
          .filter(({ at }) => now - at < MAX_AGE)
          .map(({ at, ...event }) => ({ ...event, age: Math.max(0, now - at) }) as ShopEvent),
      });
    } catch (error) {
      // Refused for good, or worth another try with the next event.
      const status = error instanceof ApiError ? error.status : 0;
      if (![400, 403, 404].includes(status)) return;
    }
    const sent = new Set(batch.map(({ id }) => id));
    const latest = readVisit(store);
    // The visitor may have said no, and so ended the visit, in the meantime.
    if (latest?.id !== visit.id) return;
    saveVisit(store, { ...latest, waiting: latest.waiting.filter(({ id }) => !sent.has(id)) });
  }
}
/** One request at a time, so nothing is sent twice. Shopping never waits for it. */
let line = Promise.resolve();
export function flush(store: string): void {
  line = line.then(() => send(store)).catch(() => undefined);
}

type Details = { page?: string; items?: { sku: string; quantity: number }[] };
export function track(
  store: string,
  name: EventName,
  details: Details = {},
  id: string = crypto.randomUUID(),
): void {
  const consent = currentConsent();
  if (!consent || !allowed(consent)) return;
  const { analytics, marketing } = consent;
  const visit = readVisit(store) ?? { id: crypto.randomUUID(), waiting: [] };
  const event = { name, id, at: Date.now(), analytics, marketing, ...details } as Waiting;
  saveVisit(store, { ...visit, waiting: [...visit.waiting, event].slice(-MAX_WAITING) });
  flush(store);
}

/** What an order says about the visitor's choice. Nothing at all without a yes. */
export function orderTracking(store: string): { tracking?: VisitInput } {
  const consent = currentConsent();
  const visit = readVisit(store);
  if (!consent || !visit || !allowed(consent)) return {};
  const { version, analytics, marketing } = consent;
  return { tracking: { visit: visit.id, version, analytics, marketing } };
}

/** Saves the choice. Taking a yes back also stops what AXIS has not passed on yet. */
export function decide(store: string, analytics: boolean, marketing: boolean): void {
  const before = currentConsent();
  const version = CONSENT_VERSION;
  const decidedAt = new Date().toISOString();
  write(CONSENT, { version, analytics, marketing, decidedAt } satisfies Decision);
  const visit = readVisit(store);
  if (!analytics && !marketing) saveVisit(store, null);
  const lessThanBefore = (before?.analytics && !analytics) || (before?.marketing && !marketing);
  if (!visit || !lessThanBefore) return;
  line = line
    .then(async () => {
      if (await hasOwnCopy()) {
        await report(store, { visit: visit.id, version, analytics, marketing, events: [] });
      }
    })
    .catch(() => undefined);
}

/** Reports something once for as long as `when` stays the same. Null waits. */
export function useTrack(
  store: string,
  name: EventName,
  when: string | null,
  details: Details,
): void {
  const yes = allowed(useConsent());
  const reported = useRef<string | null>(null);
  useEffect(() => {
    if (!yes) reported.current = null;
    else if (when !== null && reported.current !== when) {
      reported.current = when;
      // Parts of a page report before the page itself, so they wait for its view.
      if (name === 'PageView') track(store, name, details);
      else queueMicrotask(() => track(store, name, details));
    }
  });
}

/** Names the kind of page. Addresses can hold a receipt link, so they are never sent. */
export function pageOf(path: string): string {
  const [, , , part, rest] = path.split('/');
  if (!part) return 'catalog';
  if (part === 'products') return 'product';
  if (part === 'order') return 'receipt';
  return (part === 'cart' || part === 'checkout') && !rest ? part : 'other';
}
