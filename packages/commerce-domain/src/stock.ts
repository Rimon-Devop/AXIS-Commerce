import { stockState } from './metrics';

export const MOVEMENT_TYPES = [
  'opening',
  'received',
  'adjusted',
  'transferredOut',
  'transferredIn',
  'reserved',
  'released',
  'fulfilled',
  'returned',
] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

export interface Stock {
  onHand: number;
  reserved: number;
}

/**
 * Applies a change, or returns null when it would break the one stock rule:
 * 0 <= reserved <= onHand. Reserving more than is available breaks it too.
 */
export function changeStock(stock: Stock, change: Stock): Stock | null {
  const next = {
    onHand: stock.onHand + change.onHand,
    reserved: stock.reserved + change.reserved,
  };
  return next.reserved >= 0 && next.reserved <= next.onHand && Number.isSafeInteger(next.onHand)
    ? next
    : null;
}

/** When available stock fell to the reorder point, kept until it recovers. */
export function lowSince(
  stock: Stock,
  reorderPoint: number,
  previous: Date | null | undefined,
  now: Date,
): Date | null {
  if (stockState(stock.onHand - stock.reserved, reorderPoint) === 'ok') return null;
  return previous ?? now;
}
