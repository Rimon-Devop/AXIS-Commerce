import type { OrderState } from './orders';
import { assertMinor, sumMinor } from './money';

export const RETURN_STATUSES = [
  'requested',
  'approved',
  'received',
  'completed',
  'rejected',
] as const;
export type ReturnStatus = (typeof RETURN_STATUSES)[number];
/** Somebody still has to do something. */
export const OPEN_RETURN_STATUSES = ['requested', 'approved', 'received'] as const;

export const RETURN_REASONS = [
  'changedMind',
  'damaged',
  'wrongItem',
  'notAsDescribed',
  'other',
] as const;
export type ReturnReason = (typeof RETURN_REASONS)[number];

export const RETURN_ACTIONS = ['approve', 'reject', 'receive', 'complete'] as const;
export type ReturnAction = (typeof RETURN_ACTIONS)[number];

/** The whole return state machine: what may happen next. */
export function allowedReturnActions(status: ReturnStatus): ReturnAction[] {
  if (status === 'requested') return ['approve', 'reject'];
  if (status === 'approved') return ['receive', 'reject'];
  return status === 'received' ? ['complete'] : [];
}

/** Goods can come back once the order is done and paid. */
export const canBeReturned = (state: Pick<OrderState, 'status' | 'payment'>): boolean =>
  state.status === 'completed' &&
  (state.payment === 'simulatedPaid' || state.payment === 'simulatedPartRefund');

/** `amount * part / whole`, halves rounded up, without losing precision on large amounts. */
function share(amount: number, part: number, whole: number): number {
  if (whole <= 0) return 0;
  const [a, p, w] = [amount, part, whole].map((n) => BigInt(assertMinor(n))) as [
    bigint,
    bigint,
    bigint,
  ];
  return Number((a * p * 2n + w) / (w * 2n));
}

interface SoldLine {
  /** Units that were sold and sent. */
  sold: number;
  /** What was paid for them after discount, without tax. */
  netMinor: number;
  returnedBefore: number;
  returning: number;
}
export interface Refund {
  /** For each line, after its discount. */
  lines: number[];
  goodsMinor: number;
  taxMinor: number;
  refundMinor: number;
}

/**
 * What a return gives back. Each amount is everything due so far minus what was
 * due before, so many small returns never add up to more than was paid.
 */
export function priceReturn(lines: readonly SoldLine[], taxMinor: number): Refund {
  for (const line of lines) {
    if (line.returning < 0 || line.returnedBefore + line.returning > line.sold) {
      throw new RangeError('more units returned than were sold');
    }
  }
  const before = lines.map((line) => share(line.netMinor, line.returnedBefore, line.sold));
  const after = lines.map((line) =>
    share(line.netMinor, line.returnedBefore + line.returning, line.sold),
  );
  const net = sumMinor(lines.map((line) => line.netMinor));
  const given = after.map((amount, i) => amount - (before[i] as number));
  const goodsMinor = sumMinor(given);
  const tax = share(taxMinor, sumMinor(after), net) - share(taxMinor, sumMinor(before), net);
  return { lines: given, goodsMinor, taxMinor: tax, refundMinor: goodsMinor + tax };
}
