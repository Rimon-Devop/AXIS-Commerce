import type { FULFILLMENT_STATUSES, ORDER_STATUSES, PAYMENT_STATUSES } from './metrics';
import { allocateDiscount, applyBasisPoints, assertMinor, divideRound, sumMinor } from './money';

export const MAX_ORDER_LINES = 50;
export const MAX_QUANTITY = 10_000;
export const MAX_PRICE_MINOR = 100_000_000;

export interface PriceInput {
  lines: readonly { unitPriceMinor: number; quantity: number }[];
  /** Whole percent off the merchandise. */
  discountPercent: number;
  shippingMinor: number;
  taxBasisPoints: number;
}
export interface PricedOrder {
  lines: { lineMinor: number; discountMinor: number }[];
  merchandiseMinor: number;
  discountMinor: number;
  shippingMinor: number;
  taxMinor: number;
  totalMinor: number;
}

function totals(
  lines: PricedOrder['lines'],
  shippingMinor: number,
  taxBasisPoints: number,
): PricedOrder {
  const merchandiseMinor = sumMinor(lines.map((line) => line.lineMinor));
  const discountMinor = sumMinor(lines.map((line) => line.discountMinor));
  const net = merchandiseMinor - discountMinor;
  const taxMinor = applyBasisPoints(net, taxBasisPoints);
  return {
    lines,
    merchandiseMinor,
    discountMinor,
    shippingMinor,
    taxMinor,
    totalMinor: sumMinor([net, shippingMinor, taxMinor]),
  };
}

/** The only place order totals are calculated. Tax applies after discount, not to shipping. */
export function priceOrder(input: PriceInput): PricedOrder {
  const amounts = input.lines.map((line) => assertMinor(line.unitPriceMinor * line.quantity));
  const discount = applyBasisPoints(sumMinor(amounts), input.discountPercent * 100);
  const discounts = allocateDiscount(discount, amounts);
  const lines = amounts.map((lineMinor, i) => ({
    lineMinor,
    discountMinor: discounts[i] as number,
  }));
  return totals(lines, input.shippingMinor, input.taxBasisPoints);
}

/** Totals once only the kept units remain. Each line keeps its share of the discount. */
export function repriceKept(
  lines: readonly {
    unitPriceMinor: number;
    quantity: number;
    kept: number;
    discountMinor: number;
  }[],
  shippingMinor: number,
  taxBasisPoints: number,
): PricedOrder {
  const kept = lines.map((line) => ({
    lineMinor: assertMinor(line.unitPriceMinor * line.kept),
    discountMinor: divideRound(line.discountMinor * line.kept, line.quantity),
  }));
  return totals(kept, shippingMinor, taxBasisPoints);
}

export const ORDER_ACTIONS = ['edit', 'confirm', 'pay', 'fulfill', 'cancel'] as const;
export type OrderAction = (typeof ORDER_ACTIONS)[number];

export interface OrderState {
  status: (typeof ORDER_STATUSES)[number];
  payment: (typeof PAYMENT_STATUSES)[number];
  fulfillment: (typeof FULFILLMENT_STATUSES)[number];
}

/** The whole order state machine: what may happen next from a given state. */
export function allowedActions(state: OrderState): OrderAction[] {
  if (state.status === 'draft') return ['edit', 'confirm', 'cancel'];
  if (state.status !== 'confirmed') return [];
  if (state.payment === 'simulatedPaid') return ['fulfill', 'cancel'];
  // Refunds only follow a completed order, so an open one with a refund is stuck on purpose.
  if (state.payment === 'simulatedPartRefund' || state.payment === 'simulatedRefunded') return [];
  return ['pay', 'cancel'];
}
