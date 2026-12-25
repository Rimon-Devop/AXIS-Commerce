import { describe, expect, it } from 'vitest';
import {
  allowedReturnActions,
  canBeReturned,
  priceOrder,
  priceReturn,
  RETURN_STATUSES,
} from '../src';

describe('the way of a return', () => {
  it('goes forward only and ends completed or rejected', () => {
    expect(RETURN_STATUSES.map((status) => [status, allowedReturnActions(status)])).toEqual([
      ['requested', ['approve', 'reject']],
      ['approved', ['receive', 'reject']],
      ['received', ['complete']],
      ['completed', []],
      ['rejected', []],
    ]);
  });

  it('starts only from an order that is done and paid', () => {
    expect(canBeReturned({ status: 'completed', payment: 'simulatedPaid' })).toBe(true);
    expect(canBeReturned({ status: 'completed', payment: 'simulatedPartRefund' })).toBe(true);
    expect(canBeReturned({ status: 'completed', payment: 'simulatedRefunded' })).toBe(false);
    expect(canBeReturned({ status: 'confirmed', payment: 'simulatedPaid' })).toBe(false);
    expect(canBeReturned({ status: 'cancelled', payment: 'voided' })).toBe(false);
  });
});

describe('what a return gives back', () => {
  it('is the price after discount with its tax', () => {
    // 3 × 24.00 with 10% off is 64.80, so one is 21.60. Tax 8% of 64.80 is 5.18, a third is 1.73.
    const line = { sold: 3, netMinor: 6480, returnedBefore: 0, returning: 1 };
    expect(priceReturn([line], 518)).toEqual({
      lines: [2160],
      goodsMinor: 2160,
      taxMinor: 173,
      refundMinor: 2333,
    });
  });

  it('gives back exactly what was paid, however the units are split', () => {
    const order = priceOrder({
      lines: [
        { unitPriceMinor: 333, quantity: 7 },
        { unitPriceMinor: 1999, quantity: 3 },
      ],
      discountPercent: 15,
      shippingMinor: 600,
      taxBasisPoints: 800,
    });
    const sold = order.lines.map((line, i) => ({
      sold: [7, 3][i] as number,
      netMinor: line.lineMinor - line.discountMinor,
    }));
    const back = [0, 0];
    let total = 0;
    for (const [first, second] of [
      [1, 0],
      [2, 1],
      [0, 1],
      [3, 0],
      [1, 1],
    ] as const) {
      const given = priceReturn(
        sold.map((line, i) => ({
          ...line,
          returnedBefore: back[i] as number,
          returning: i ? second : first,
        })),
        order.taxMinor,
      );
      expect(given.refundMinor).toBeGreaterThanOrEqual(0);
      total += given.refundMinor;
      back[0] = (back[0] as number) + first;
      back[1] = (back[1] as number) + second;
    }
    expect(total).toBe(order.totalMinor - 600);
  });

  it('refuses more units than were sold, and copes with free goods and large amounts', () => {
    const line = { sold: 2, netMinor: 1000, returnedBefore: 1, returning: 2 };
    expect(() => priceReturn([line], 80)).toThrow('more units');
    expect(priceReturn([{ ...line, netMinor: 0, returning: 1 }], 0).refundMinor).toBe(0);
    const large = { sold: 1000, netMinor: 5_000_000_000_000, returnedBefore: 0, returning: 1000 };
    expect(priceReturn([large], 400_000_000_000).refundMinor).toBe(5_400_000_000_000);
  });
});
