import { describe, expect, it } from 'vitest';
import {
  coverage,
  addDays,
  allocateDiscount,
  applyBasisPoints,
  averageOrderValue,
  countDays,
  dayInZone,
  divideRound,
  formatMinor,
  isDayKey,
  listDays,
  previousPeriod,
  relativeChange,
  startOfDay,
  stockState,
  sumMinor,
  utcRange,
} from '../src/index';

describe('money', () => {
  it('rejects fractions and unsafe integers', () => {
    expect(() => sumMinor([1.5])).toThrow(RangeError);
    expect(() => sumMinor([Number.MAX_SAFE_INTEGER, 1])).toThrow(RangeError);
  });

  it('rounds halves away from zero', () => {
    expect(divideRound(5, 2)).toBe(3);
    expect(divideRound(-5, 2)).toBe(-3);
    expect(divideRound(4, 3)).toBe(1);
    expect(applyBasisPoints(14_400, 800)).toBe(1_152);
  });

  it('allocates a discount without losing a unit', () => {
    expect(allocateDiscount(100, [100, 100, 100])).toEqual([34, 33, 33]);
    expect(allocateDiscount(1_000, [10_800, 4_600])).toEqual([701, 299]);
    expect(allocateDiscount(0, [5, 5])).toEqual([0, 0]);
    expect(allocateDiscount(10, [0, 10])).toEqual([0, 10]);
  });

  it('keeps allocation exact and within each line for many inputs', () => {
    for (let seed = 1; seed <= 500; seed += 1) {
      const lines = [seed * 37, (seed * 101) % 997, (seed * 53) % 211];
      const discount = (seed * 71) % (sumMinor(lines) + 1);
      const parts = allocateDiscount(discount, lines);
      expect(sumMinor(parts)).toBe(discount);
      parts.forEach((part, i) => expect(part).toBeLessThanOrEqual(lines[i] as number));
    }
  });

  it('refuses a discount above merchandise', () => {
    expect(() => allocateDiscount(11, [10])).toThrow(RangeError);
  });

  it('formats with the currency', () => {
    expect(formatMinor(1_409_573, 'USD')).toBe('$14,095.73');
  });
});

describe('dates', () => {
  it('validates real calendar days', () => {
    expect(isDayKey('2026-02-28')).toBe(true);
    expect(isDayKey('2026-02-29')).toBe(false);
    expect(isDayKey('2026-2-1')).toBe(false);
  });

  it('adds, counts and lists days', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(countDays('2026-11-01', '2026-11-30')).toBe(30);
    expect(listDays('2026-11-29', '2026-12-01')).toEqual([
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
    ]);
  });

  it('uses the preceding period of equal length', () => {
    expect(previousPeriod('2026-11-01', '2026-11-30')).toEqual({
      from: '2026-10-02',
      to: '2026-10-31',
    });
  });

  it('finds local midnight on both sides of a clock change', () => {
    expect(startOfDay('2026-11-01', 'America/New_York').toISOString()).toBe(
      '2026-11-01T04:00:00.000Z',
    );
    expect(startOfDay('2026-11-02', 'America/New_York').toISOString()).toBe(
      '2026-11-02T05:00:00.000Z',
    );
    expect(startOfDay('2026-11-30', 'Asia/Dhaka').toISOString()).toBe('2026-11-29T18:00:00.000Z');
  });

  it('covers a 25 hour day', () => {
    const { start, end } = utcRange('2026-11-01', '2026-11-01', 'America/New_York');
    expect(end.getTime() - start.getTime()).toBe(25 * 3_600_000);
  });

  it('handles a midnight that does not exist', () => {
    // Beirut moved from 00:00 to 01:00 on 29 March 2026.
    const start = startOfDay('2026-03-29', 'Asia/Beirut');
    expect(dayInZone(start, 'Asia/Beirut')).toBe('2026-03-29');
    expect(dayInZone(new Date(start.getTime() - 1), 'Asia/Beirut')).toBe('2026-03-28');
  });
});

describe('metrics', () => {
  it('returns null instead of dividing by zero', () => {
    expect(averageOrderValue(0, 0)).toBeNull();
    expect(relativeChange(500, 0)).toBeNull();
    expect(relativeChange(null, 5)).toBeNull();
    expect(relativeChange(150, 100)).toBe(0.5);
  });

  it('calls a period covered only when records start on or before its first day', () => {
    const october = { from: '2026-10-01', to: '2026-10-31' };
    expect(coverage(october, '2026-10-01')).toBe('complete');
    expect(coverage(october, '2026-10-02')).toBe('incomplete');
    expect(coverage(october, '2026-10-31')).toBe('incomplete');
    expect(coverage(october, '2026-11-01')).toBe('none');
    expect(coverage(october, null)).toBe('none');
  });

  it('classifies stock at the boundary', () => {
    expect(stockState(0, 5)).toBe('out');
    expect(stockState(5, 5)).toBe('low');
    expect(stockState(6, 5)).toBe('ok');
  });
});
