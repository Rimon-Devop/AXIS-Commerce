import type { PipelineStage } from 'mongoose';
import mongoose from 'mongoose';
import type { FulfillmentQuery, FulfillmentQueue } from '@axis/contracts';
import type { OrderDoc, ReservationDoc } from '../db/models';
import type { WorkspaceScope } from '../db/scope';
import { lateBefore, openOrdersFilter } from './dashboard';
import { requireStore } from './shared';

const LISTED = 50;

/** What to pack next. Quantities come from the stock held for each order. */
export async function getFulfillmentQueue(
  scope: WorkspaceScope,
  query: FulfillmentQuery,
): Promise<FulfillmentQueue> {
  const store = await requireStore(scope, query.store);
  const open = openOrdersFilter(store);
  const [orders, unpaid, places] = await Promise.all([
    scope.aggregate<OrderDoc & { held: ReservationDoc[] }>(
      'Order',
      { ...open, paymentStatus: 'simulatedPaid' },
      [
        scope.joinMany('Reservation', 'orderId', 'held'),
        { $sort: { orderedAt: 1, _id: 1 } },
      ] as PipelineStage[],
    ),
    scope.count('Order', {
      ...open,
      fulfillmentStatus: mongoose.trusted(open.fulfillmentStatus),
      paymentStatus: 'unpaid',
    }),
    scope.find('Location', {}, { sort: { priority: 1, _id: 1 } }),
  ]);
  const waiting = orders.map((order) => ({
    order,
    lines: order.held.flatMap((hold) => {
      const quantity = hold.quantity - hold.fulfilledQuantity - hold.releasedQuantity;
      return quantity > 0 ? [{ hold, quantity, at: String(hold.locationId) }] : [];
    }),
  }));
  const here = (at: string) => !query.location || at === query.location;
  const matching = waiting.filter(({ lines }) => lines.some((line) => here(line.at)));
  const page = matching.slice(0, LISTED);
  const variants = await scope.find('Variant', {
    _id: mongoose.trusted({
      $in: page.flatMap(({ lines }) => lines.map((line) => line.hold.variantId)),
    }),
  });
  const late = lateBefore(scope);
  const sum = (lines: { quantity: number }[]) => lines.reduce((n, line) => n + line.quantity, 0);
  return {
    orders: page.map(({ order, lines }) => ({
      id: String(order._id),
      orderNo: order.orderNo,
      version: order.version,
      placedAt: order.orderedAt.toISOString(),
      late: order.orderedAt <= late,
      customer: order.customerName,
      elsewhere: sum(lines.filter((line) => !here(line.at))),
      lines: lines
        .filter((line) => here(line.at))
        .map(({ hold, quantity, at }) => {
          const item = order.items.find((entry) => entry.variantId.equals(hold.variantId));
          return {
            variantId: String(hold.variantId),
            sku: item?.sku ?? '',
            title: item?.title ?? '',
            image: variants.find((v) => v._id.equals(hold.variantId))?.image ?? null,
            quantity,
            location: places.find((place) => String(place._id) === at)?.name ?? '',
          };
        }),
    })),
    total: matching.length,
    unpaid,
    locations: places.flatMap((place) => {
      const id = String(place._id);
      const units = sum(waiting.flatMap(({ lines }) => lines.filter((line) => line.at === id)));
      return units || id === query.location ? [{ id, name: place.name, units }] : [];
    }),
  };
}
