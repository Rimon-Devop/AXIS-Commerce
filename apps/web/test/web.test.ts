import { describe, expect, it } from 'vitest';
import type { Store } from '@axis/contracts';
import { change, dayRange, money, moneyAxis } from '../src/format';
import { layout, PITCH, timeTicks } from '../src/marketing/stream-layout';
import { readFilters } from '../src/overview/filters';
import { pageOf } from '../src/shop/tracking';
import { axisTicks, dateTicks } from '../src/ui/scale';

describe('format', () => {
  it('writes money and change', () => {
    expect(money(1_066_970, 'USD')).toBe('$10,669.70');
    expect(money(-500, 'USD')).toBe('−$5.00');
    expect(money(6_275_450, 'BDT')).toBe('৳62,754.50');
    expect(moneyAxis(80_000, 'USD')).toBe('$800');
    expect(change(-0.1122)).toBe('−11.2%');
    expect(change(0.0001)).toBe('0.0%');
  });

  it('shortens date ranges', () => {
    expect(dayRange('2026-11-01', '2026-11-30')).toBe('1–30 Nov 2026');
    expect(dayRange('2026-10-28', '2026-11-03')).toBe('28 Oct – 3 Nov 2026');
    expect(dayRange('2025-12-30', '2026-01-02')).toBe('30 Dec 2025 – 2 Jan 2026');
    expect(dayRange('2026-11-30', '2026-11-30', false)).toBe('30 Nov');
  });
});

describe('chart scale', () => {
  it('uses round steps that cover the maximum', () => {
    expect(axisTicks(0)).toEqual([0]);
    expect(axisTicks(76_300)).toEqual([0, 20_000, 40_000, 60_000, 80_000]);
    for (const max of [1, 99, 12_345, 999_999])
      expect(axisTicks(max).at(-1)).toBeGreaterThanOrEqual(max);
  });

  it('never splits an order', () => {
    for (const max of [1, 2, 3, 5, 6, 9, 10, 37]) {
      const ticks = axisTicks(max);
      const steps = ticks.slice(1).map((tick, i) => tick - (ticks[i] as number));
      expect(new Set(steps).size, `${max}: ${ticks.join()}`).toBe(1);
      expect(steps[0]).toBeGreaterThanOrEqual(1);
      expect(ticks.at(-1)).toBeGreaterThanOrEqual(max);
    }
  });

  it('labels both ends without repeats', () => {
    expect(dateTicks(1, 6)).toEqual([0]);
    expect(dateTicks(3, 6)).toEqual([0, 1, 2]);
    expect(dateTicks(30, 4)).toEqual([0, 10, 19, 29]);
  });
});

describe('filters in the address', () => {
  const stores = [
    { slug: 'home', today: '2026-11-30' },
    { slug: 'dhaka', today: '2026-12-01' },
  ] as Store[];
  const read = (query: string) => readFilters(new URLSearchParams(query), stores);

  it('defaults to the first store and the last 30 days', () => {
    expect(read('')).toMatchObject({
      store: { slug: 'home' },
      from: '2026-11-01',
      to: '2026-11-30',
    });
  });

  it('keeps valid values and drops invalid ones', () => {
    expect(read('store=dhaka&from=2026-10-01&to=2026-10-05&queue=late')).toMatchObject({
      store: { slug: 'dhaka' },
      from: '2026-10-01',
      queue: 'late',
    });
    for (const bad of [
      'from=2026-02-30&to=2026-03-01',
      'from=2026-11-09&to=2026-11-01',
      'from=2020-01-01&to=2026-01-01',
    ]) {
      expect(read(`${bad}&store=nope&queue=nope`)).toMatchObject({
        store: { slug: 'home' },
        from: '2026-11-01',
        queue: undefined,
      });
    }
  });
});

describe('the event stream', () => {
  const at = (iso: string) => Date.parse(iso);
  it('labels local round times, and midnights over several days', () => {
    const hour = [at('2026-11-30T21:00:00Z'), at('2026-11-30T22:00:00Z')] as const;
    expect(timeTicks(...hour, 'America/New_York', 4).map((tick) => tick.label)).toEqual([
      '16:00',
      '16:20',
      '16:40',
      '17:00',
    ]);
    const week = [at('2026-11-23T22:00:00Z'), at('2026-11-30T22:00:00Z')] as const;
    const days = timeTicks(...week, 'America/New_York', 7);
    expect(days.map((tick) => tick.label)[0]).toBe('24 Nov');
    expect(days).toHaveLength(7);
    // Midnight in New York is 05:00 UTC.
    expect(new Date(days[0]?.at ?? 0).toISOString()).toBe('2026-11-24T05:00:00.000Z');
  });

  it('piles up events of one moment and keeps both arrivals of one event together', () => {
    const row = (id: string, ms: number, server = false) =>
      ({ id, at: new Date(ms).toISOString(), browser: true, server }) as never;
    const spots = layout([row('c', 100), row('b', 5, true), row('a', 0)], (ms) => ms);
    expect(spots.map(({ row: { id }, up, down }) => [id, up, down])).toEqual([
      ['a', 0, null],
      ['b', 1, 0],
      ['c', 0, null],
    ]);
    expect(PITCH).toBeGreaterThan(5);
  });
});

describe('the shop emitter', () => {
  it('names the kind of page and never its address', () => {
    expect(pageOf('/shop/home')).toBe('catalog');
    expect(pageOf('/shop/home/products/mug')).toBe('product');
    expect(pageOf('/shop/home/cart')).toBe('cart');
    expect(pageOf('/shop/home/order/a-secret-token')).toBe('receipt');
    expect(pageOf('/shop/home/anything/else')).toBe('other');
  });
});
