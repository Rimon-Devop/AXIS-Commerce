import { canBeReturned, priceReturn, type Currency, type Refund } from '@axis/commerce-domain';
import type { OrderDoc, ReturnDoc } from '../db/models';
import type { WorkspaceScope } from '../db/scope';

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** What a return gives back, given everything the order has given back already. */
export function priceFor(order: OrderDoc, items: ReturnDoc['items']): Refund {
  return priceReturn(
    order.items.map((line) => ({
      sold: line.quantity - line.cancelledQuantity,
      netMinor: line.lineMinor - line.discountMinor,
      returnedBefore: line.returnedQuantity ?? 0,
      returning: items.find((item) => item.variantId.equals(line.variantId))?.quantity ?? 0,
    })),
    order.taxMinor,
  );
}

/** The recorded amounts of a completed return, or what completing it now would give back. */
export function amounts(order: OrderDoc, entry: ReturnDoc): Refund {
  if (entry.status !== 'completed' && entry.status !== 'rejected') {
    return priceFor(order, entry.items);
  }
  return {
    lines: order.items.map(
      (line) => entry.items.find((item) => item.variantId.equals(line.variantId))?.amountMinor ?? 0,
    ),
    goodsMinor: entry.goodsMinor,
    taxMinor: entry.taxMinor,
    refundMinor: entry.goodsMinor + entry.taxMinor,
  };
}

export const returnRow = (order: OrderDoc, entry: ReturnDoc) => ({
  id: String(entry._id),
  returnNo: entry.returnNo,
  status: entry.status,
  reason: entry.reason,
  units: entry.units,
  requestedAt: entry.requestedAt.toISOString(),
  currency: order.currency as Currency,
  refundMinor: amounts(order, entry).refundMinor,
});

/** What an order's page says about returns. */
export async function returnsOfOrder(scope: WorkspaceScope, order: OrderDoc, native: boolean) {
  const entries = await scope.find(
    'Return',
    { orderId: order._id },
    { sort: { requestedAt: -1, _id: -1 } },
  );
  const free = returnable(order, entries);
  return {
    numbers: new Map(entries.map((entry) => [String(entry._id), entry.returnNo])),
    returns: entries.map((entry) => returnRow(order, entry)),
    returnable: free,
    canReturn:
      native &&
      scope.permissions.has('returns:request') &&
      canBeReturned({ status: order.status, payment: order.paymentStatus }) &&
      sum(free) > 0,
  };
}

/** For each line, the units that were sent and are in no return that still counts. */
export function returnable(order: OrderDoc, entries: ReturnDoc[]): number[] {
  const counting = entries.filter((entry) => entry.status !== 'rejected');
  return order.items.map(
    (line) =>
      line.fulfilledQuantity -
      sum(
        counting.flatMap((entry) =>
          entry.items
            .filter((item) => item.variantId.equals(line.variantId))
            .map((item) => item.quantity),
        ),
      ),
  );
}
