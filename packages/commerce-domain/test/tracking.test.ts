import { describe, expect, it } from 'vitest';
import {
  blockReason,
  CONSENT_CHOICES,
  EVENT_NAMES,
  funnel,
  MAX_ATTEMPTS,
  NO_CONSENT,
  retryDelay,
} from '../src';

const source = { state: 'active', consent: 'marketing', events: EVENT_NAMES } as const;
const yes = { analytics: true, marketing: true };

describe('consent', () => {
  it.each([
    ['analytics', { analytics: true, marketing: false }, null],
    ['analytics', { analytics: false, marketing: true }, 'consent'],
    ['marketing', { analytics: true, marketing: false }, 'consent'],
    ['marketing', { analytics: false, marketing: true }, null],
    ['both', { analytics: true, marketing: false }, 'consent'],
    ['both', { analytics: false, marketing: true }, 'consent'],
    ['both', yes, null],
  ] as const)('a source that needs %s, given %j', (consent, given, result) => {
    expect(blockReason({ ...source, consent }, { name: 'Purchase', consent: given })).toBe(result);
  });

  it('no choice is a no for every rule a source can have', () => {
    for (const consent of Object.values(CONSENT_CHOICES).flat()) {
      const event = { name: 'PageView', consent: NO_CONSENT } as const;
      expect(blockReason({ ...source, consent }, event)).toBe('consent');
    }
  });

  it('is reported before a paused source or an event that is off', () => {
    const paused = { ...source, state: 'paused', events: ['Purchase'] } as const;
    expect(blockReason(paused, { name: 'PageView', consent: NO_CONSENT })).toBe('consent');
    expect(blockReason(paused, { name: 'PageView', consent: yes })).toBe('paused');
    expect(blockReason({ ...paused, state: 'active' }, { name: 'PageView', consent: yes })).toBe(
      'eventOff',
    );
  });
});

it('waits longer after each failure and never too long', () => {
  const waits = Array.from({ length: MAX_ATTEMPTS - 1 }, (_, i) => retryDelay(i + 1, 0));
  expect(waits).toEqual([15_000, 60_000, 240_000]);
  expect(retryDelay(1, 1)).toBe(18_000);
});

it('counts a visit in every step up to its last', () => {
  // 5 only looked, 3 opened a product, 2 stopped at checkout, 1 bought.
  expect(funnel([5, 3, 0, 2, 1])).toEqual([11, 6, 3, 3, 1]);
  expect(funnel([0, 0, 0, 0, 0])).toEqual([0, 0, 0, 0, 0]);
});
