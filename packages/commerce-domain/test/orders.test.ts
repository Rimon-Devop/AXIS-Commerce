import { describe, expect, it } from 'vitest';
import {
  allowedActions,
  changeStock,
  FULFILLMENT_STATUSES,
  lowSince,
  ORDER_STATUSES,
  parseMinor,
  PAYMENT_STATUSES,
  priceOrder,
  repriceKept,
} from '../src';

describe('order totals', () => {
  it('matches a sum worked out by hand', () => {
    // 2 x 24.00 + 3 x 16.00 = 96.00, 10% off = 86.40, 8% tax = 6.912, shipping 6.00
    const order = priceOrder({
      lines: [
        { unitPriceMinor: 2400, quantity: 2 },
        { unitPriceMinor: 1600, quantity: 3 },
      ],
      discountPercent: 10,
      shippingMinor: 600,
      taxBasisPoints: 800,
    });
    expect(order).toEqual({
      lines: [
        { lineMinor: 4800, discountMinor: 480 },
        { lineMinor: 4800, discountMinor: 480 },
      ],
      merchandiseMinor: 9600,
      discountMinor: 960,
      shippingMinor: 600,
      taxMinor: 691,
      totalMinor: 9931,
    });
  });

  it('keeps each line discount in proportion when units are cancelled', () => {
    const kept = repriceKept(
      [
        { unitPriceMinor: 2400, quantity: 2, kept: 2, discountMinor: 480 },
        { unitPriceMinor: 1600, quantity: 3, kept: 1, discountMinor: 481 },
      ],
      600,
      800,
    );
    // 64.00 - 4.80 - 1.60 = 57.60, tax 4.608
    expect(kept).toMatchObject({
      merchandiseMinor: 6400,
      discountMinor: 640,
      taxMinor: 461,
      totalMinor: 6821,
    });
  });
});

describe('order states', () => {
  it('allows only the documented steps', () => {
    const table: Record<string, string[]> = {};
    for (const status of ORDER_STATUSES)
      for (const payment of PAYMENT_STATUSES)
        for (const fulfillment of FULFILLMENT_STATUSES) {
          const actions = allowedActions({ status, payment, fulfillment });
          if (actions.length) table[`${status} ${payment}`] = actions;
        }
    const draft = ['edit', 'confirm', 'cancel'];
    expect(table).toEqual({
      'draft unpaid': draft,
      'draft simulatedPaid': draft,
      'draft simulatedFailed': draft,
      'draft voided': draft,
      'draft simulatedPartRefund': draft,
      'draft simulatedRefunded': draft,
      'confirmed unpaid': ['pay', 'cancel'],
      'confirmed simulatedPaid': ['fulfill', 'cancel'],
      'confirmed simulatedFailed': ['pay', 'cancel'],
      'confirmed voided': ['pay', 'cancel'],
    });
  });
});

describe('stock', () => {
  it('never lets reserved go below zero or above what is on hand', () => {
    const stock = { onHand: 5, reserved: 3 };
    expect(changeStock(stock, { onHand: 0, reserved: 2 })).toEqual({ onHand: 5, reserved: 5 });
    expect(changeStock(stock, { onHand: 0, reserved: 3 })).toBeNull();
    expect(changeStock(stock, { onHand: -3, reserved: 0 })).toBeNull();
    expect(changeStock(stock, { onHand: -3, reserved: -3 })).toEqual({ onHand: 2, reserved: 0 });
    expect(changeStock(stock, { onHand: 0, reserved: -4 })).toBeNull();
  });

  it('remembers when stock first ran low', () => {
    const [then, now] = [new Date(1), new Date(2)];
    expect(lowSince({ onHand: 9, reserved: 0 }, 5, then, now)).toBeNull();
    expect(lowSince({ onHand: 5, reserved: 0 }, 5, null, now)).toBe(now);
    expect(lowSince({ onHand: 1, reserved: 0 }, 5, then, now)).toBe(then);
  });
});

it('reads typed prices exactly', () => {
  expect(parseMinor('24', 'USD')).toBe(2400);
  expect(parseMinor(' 24.5 ', 'USD')).toBe(2450);
  expect(parseMinor('0.29', 'USD')).toBe(29);
  for (const bad of ['', '-1', '1,000', '1.234', '1e3', '.5', '$5']) {
    expect(parseMinor(bad, 'USD')).toBeNull();
  }
});
