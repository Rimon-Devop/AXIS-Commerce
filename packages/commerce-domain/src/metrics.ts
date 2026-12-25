import type { DayKey } from './dates';
import { divideRound } from './money';

export const ORDER_STATUSES = ['draft', 'confirmed', 'completed', 'cancelled'] as const;
export const PAYMENT_STATUSES = [
  'unpaid',
  'simulatedPaid',
  'simulatedFailed',
  'voided',
  /** Only a completed return leads here. */
  'simulatedPartRefund',
  'simulatedRefunded',
] as const;
export const FULFILLMENT_STATUSES = ['unfulfilled', 'partiallyFulfilled', 'fulfilled'] as const;

/** Orders that count towards sales. Drafts and cancelled orders do not. */
export const ELIGIBLE_ORDER_STATUSES = ['confirmed', 'completed'] as const;
export const OPEN_FULFILLMENT_STATUSES = ['unfulfilled', 'partiallyFulfilled'] as const;

/** An open order is late once it has waited this long. */
export const LATE_FULFILLMENT_HOURS = 48;
/** An imported store is stale once this long has passed since its last sync. */
export const STALE_SYNC_HOURS = 24;

/** Null when there are no orders, never zero or infinity. */
export function averageOrderValue(netSalesMinor: number, orderCount: number): number | null {
  return orderCount === 0 ? null : divideRound(netSalesMinor, orderCount);
}

/** Relative change, or null when there is no meaningful baseline. */
export function relativeChange(current: number | null, baseline: number | null): number | null {
  if (current === null || baseline === null || baseline <= 0) return null;
  return (current - baseline) / baseline;
}

/** Whether records cover an earlier period, so that comparing with it is fair. */
export type Coverage = 'complete' | 'incomplete' | 'none';
export function coverage(
  period: { from: DayKey; to: DayKey },
  recordsFrom: DayKey | null,
): Coverage {
  if (recordsFrom === null || recordsFrom > period.to) return 'none';
  return recordsFrom > period.from ? 'incomplete' : 'complete';
}

export type StockState = 'out' | 'low' | 'ok';
export function stockState(available: number, reorderPoint: number): StockState {
  if (available <= 0) return 'out';
  return available <= reorderPoint ? 'low' : 'ok';
}
