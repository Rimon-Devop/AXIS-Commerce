import { describe, expect, it } from 'vitest';
import { afterFailure, canRetryJob, compareSource } from '../src';

describe('what follows a failed try', () => {
  it('waits longer each time and then stops', () => {
    const steps = [1, 2, 3, 4].map((tries) => afterFailure(tries, 4, 'timeout', 0));
    expect(steps).toEqual([
      { state: 'retrying', delay: 15_000 },
      { state: 'retrying', delay: 60_000 },
      { state: 'retrying', delay: 240_000 },
      { state: 'dead' },
    ]);
    expect(afterFailure(1, 4, 'timeout', 1)).toEqual({ state: 'retrying', delay: 18_000 });
  });

  it.each(['credentials', 'invalid', 'unsupported'] as const)('never repeats %s', (category) => {
    expect(afterFailure(1, 4, category, 0)).toEqual({ state: 'failed' });
  });

  it('waits as long as the other side asks, within reason', () => {
    expect(afterFailure(1, 4, 'rateLimited', 0, 40_000)).toMatchObject({ delay: 40_000 });
    expect(afterFailure(1, 4, 'rateLimited', 0, 1000)).toMatchObject({ delay: 15_000 });
    expect(afterFailure(1, 4, 'rateLimited', 0, 86_400_000)).toMatchObject({ delay: 900_000 });
  });

  it('lets a person add tries to stopped jobs only, up to ten', () => {
    expect(canRetryJob('dead', 4)).toBe(true);
    expect(canRetryJob('failed', 1)).toBe(true);
    expect(canRetryJob('dead', 10)).toBe(false);
    for (const state of ['queued', 'running', 'retrying', 'succeeded', 'cancelled'] as const) {
      expect(canRetryJob(state, 1)).toBe(false);
    }
  });
});

describe('late and repeated news from another shop', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 10, 30, 12, minute));
  const stored = { modifiedAt: at(5), hash: 'a' };

  it('never replaces newer data with older data', () => {
    expect(compareSource(stored, { modifiedAt: at(4), hash: 'b' })).toBe('stale');
    expect(compareSource(stored, { modifiedAt: at(6), hash: 'b' })).toBe('apply');
  });
  it('recognises what it already has', () => {
    expect(compareSource(stored, { modifiedAt: at(5), hash: 'a' })).toBe('unchanged');
    expect(compareSource(stored, { modifiedAt: at(9), hash: 'a' })).toBe('unchanged');
  });
  it('takes a change within the same second, and anything when nothing is known', () => {
    expect(compareSource(stored, { modifiedAt: at(5), hash: 'b' })).toBe('apply');
    expect(compareSource({ modifiedAt: null, hash: null }, { modifiedAt: at(1), hash: 'a' })).toBe(
      'apply',
    );
  });
});
