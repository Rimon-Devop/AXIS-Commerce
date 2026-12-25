import mongoose from 'mongoose';
import { allowedActions, ELIGIBLE_ORDER_STATUSES, utcRange } from '@axis/commerce-domain';
import type {
  CustomerOptions,
  OrderDetail,
  OrderQueues,
  OrderRow,
  Orders,
  OrdersQuery,
} from '@axis/contracts';
import type { OrderDoc, StoreDoc } from '../db/models';
import type { WorkspaceScope } from '../db/scope';
import { notFound } from '../http/errors';
import { returnsOfOrder } from './return-view';
import { lateBefore, openOrdersFilter } from './dashboard';
import { afterCursor, contains, encodeCursor, oid, requireStore } from './shared';

const { trusted } = mongoose;

function queueFilters(scope: WorkspaceScope, store: StoreDoc) {
  const open = openOrdersFilter(store);
  return {
    all: { storeId: store._id },
    open,
    ready: { ...open, paymentStatus: 'simulatedPaid' },
    late: { ...open, orderedAt: { $lte: lateBefore(scope) } },
    unpaid: { storeId: store._id, status: 'confirmed', paymentStatus: 'unpaid' },
    draft: { storeId: store._id, status: 'draft' },
  };
}

export type OrderWithChannel = OrderDoc & { channel: { name: string } };
export const orderRow = (order: OrderWithChannel): OrderRow => ({
  id: String(order._id),
  orderNo: order.orderNo,
  placedAt: order.orderedAt.toISOString(),
  customer: order.customerName,
  channel: order.channel.name,
  status: order.status,
  payment: order.paymentStatus,
  fulfillment: order.fulfillmentStatus,
  units: order.units,
  totalMinor: order.totalMinor,
  currency: order.currency as OrderRow['currency'],
});

export async function listOrders(scope: WorkspaceScope, query: OrdersQuery): Promise<Orders> {
  const store = await requireStore(scope, query.store);
  // Separate conditions, so a filter narrows a queue and never replaces part of it.
  const narrowed: Record<string, unknown>[] = [];
  if (query.channel) narrowed.push({ channelId: oid(query.channel) });
  if (query.status) {
    narrowed.push({
      status: query.status === 'sales' ? { $in: [...ELIGIBLE_ORDER_STATUSES] } : query.status,
    });
  }
  if (query.payment) narrowed.push({ paymentStatus: query.payment });
  // A cancelled order has nothing left to send, whatever its lines say.
  if (query.fulfillment) {
    narrowed.push({ fulfillmentStatus: query.fulfillment, status: { $ne: 'cancelled' } });
  }
  if (query.from) {
    narrowed.push({ orderedAt: { $gte: utcRange(query.from, query.from, store.timezone).start } });
  }
  if (query.to) {
    narrowed.push({ orderedAt: { $lt: utcRange(query.to, query.to, store.timezone).end } });
  }
  if (query.q) {
    const match = contains(query.q);
    narrowed.push({
      $or: [{ orderNo: match }, { customerName: match }, { 'items.sku': query.q.toUpperCase() }],
    });
  }
  const filter = {
    ...queueFilters(scope, store)[query.queue ?? 'all'],
    ...(narrowed.length ? { $and: narrowed } : {}),
  };
  const newest = { $sort: { orderedAt: -1, _id: -1 } } as const;
  const [rows, [matched]] = await Promise.all([
    scope.aggregate<OrderWithChannel>('Order', filter, [
      ...afterCursor(query.cursor, 'orderedAt'),
      newest,
      { $limit: query.limit + 1 },
      ...scope.join('Channel', 'channelId', 'channel'),
      // A join does not promise to keep the order.
      newest,
    ]),
    scope.aggregate<{ total: number }>('Order', filter, [{ $count: 'total' }]),
  ]);
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    items: page.map(orderRow),
    total: matched?.total ?? 0,
    nextCursor: rows.length > query.limit && last ? encodeCursor(last.orderedAt, last._id) : null,
  };
}

export async function getOrderQueues(
  scope: WorkspaceScope,
  query: { store: string },
): Promise<OrderQueues> {
  const store = await requireStore(scope, query.store);
  const { all, ...queues } = queueFilters(scope, store);
  const [[counts], channels] = await Promise.all([
    scope.aggregate<Record<string, { n: number }[]>>('Order', all, [
      {
        $facet: Object.fromEntries(
          Object.entries({ ...queues, all }).map(([name, filter]) => [
            name,
            [{ $match: filter }, { $count: 'n' }],
          ]),
        ),
      },
    ]),
    scope.find('Channel', { storeId: store._id }, { sort: { name: 1 } }),
  ]);
  const count = (name: string) => counts?.[name]?.[0]?.n ?? 0;
  return {
    all: count('all'),
    open: count('open'),
    ready: count('ready'),
    late: count('late'),
    unpaid: count('unpaid'),
    draft: count('draft'),
    channels: channels.map((channel) => ({ id: String(channel._id), name: channel.name })),
  };
}

export async function findOrder(
  scope: WorkspaceScope,
  id: string,
  tx?: mongoose.ClientSession,
): Promise<{ order: OrderDoc; store: StoreDoc }> {
  const order = await scope.findOne('Order', { _id: id }, tx);
  const store = order && (await scope.findOne('Store', { _id: order.storeId }, tx));
  if (!order || !store) throw notFound('Order not found.');
  return { order, store };
}

export async function getOrder(scope: WorkspaceScope, id: string): Promise<OrderDetail> {
  const { order, store } = await findOrder(scope, id);
  const orderId = order._id;
  const back = await returnsOfOrder(scope, order, store.type === 'native');
  const variantIds = order.items.map((item) => item.variantId);
  const [channel, reservations, locations, shipments, payment, notes, history, variants] =
    await Promise.all([
      scope.findOne('Channel', { _id: order.channelId }),
      scope.find('Reservation', { orderId }),
      scope.find('Location', {}),
      scope.find('Fulfillment', { orderId }, { sort: { at: 1, _id: 1 } }),
      scope.findOne('Payment', { orderId }),
      scope.find('Note', { orderId }, { sort: { at: -1, _id: -1 }, limit: 200 }),
      scope.find(
        'AuditLog',
        { resourceId: trusted({ $in: [orderId, ...back.numbers.keys()] }) },
        { sort: { at: -1, _id: -1 }, limit: 200 },
      ),
      scope.find('Variant', { _id: trusted({ $in: variantIds }) }),
    ]);
  const placeOf = new Map(
    reservations.map((r) => [
      String(r.variantId),
      locations.find((l) => l._id.equals(r.locationId))?.name ?? null,
    ]),
  );
  const productOf = new Map(variants.map((v) => [String(v._id), String(v.productId)]));
  const closed = order.status !== 'confirmed' && order.status !== 'draft';

  return {
    id: String(orderId),
    orderNo: order.orderNo,
    version: order.version,
    store: { slug: store.slug, name: store.name, type: store.type },
    status: order.status,
    payment: order.paymentStatus,
    fulfillment: order.fulfillmentStatus,
    placedAt: order.orderedAt.toISOString(),
    customer: { id: String(order.customerId), name: order.customerName },
    channel: channel?.name ?? 'Unknown',
    externalId: order.externalId ?? null,
    currency: order.currency as OrderDetail['currency'],
    items: order.items.map((item, index) => {
      const variantId = String(item.variantId);
      return {
        variantId,
        productId: productOf.get(variantId) ?? '',
        sku: item.sku,
        title: item.title,
        quantity: item.quantity,
        fulfilled: item.fulfilledQuantity,
        cancelled: item.cancelledQuantity,
        returned: item.returnedQuantity ?? 0,
        returnable: back.returnable[index] ?? 0,
        remaining: closed ? 0 : item.quantity - item.fulfilledQuantity - item.cancelledQuantity,
        unitPriceMinor: item.unitPriceMinor,
        lineMinor: item.lineMinor,
        discountMinor: item.discountMinor,
        location: placeOf.get(variantId) ?? null,
      };
    }),
    discountPercent: order.discountPercent,
    merchandiseMinor: order.merchandiseMinor,
    discountMinor: order.discountMinor,
    shippingMinor: order.shippingMinor,
    taxMinor: order.taxMinor,
    totalMinor: order.totalMinor,
    paidMinor: payment?.state === 'simulatedPaid' ? payment.amountMinor : 0,
    refundedMinor: order.refundedMinor ?? 0,
    returns: back.returns,
    canReturn: back.canReturn,
    shipments: shipments.map((shipment) => ({
      id: String(shipment._id),
      at: shipment.at.toISOString(),
      trackingRef: shipment.trackingRef,
      items: shipment.items.map(({ title, quantity }) => ({ title, quantity })),
    })),
    notes: notes.map((note) => ({
      id: String(note._id),
      body: note.body,
      author: note.authorName,
      at: note.at.toISOString(),
    })),
    timeline: history.map((entry) => ({
      id: String(entry._id),
      summary:
        entry.resourceType === 'return'
          ? `${back.numbers.get(String(entry.resourceId))}: ${entry.summary}`
          : entry.summary,
      actor: entry.actorName,
      at: entry.at.toISOString(),
    })),
    actions:
      store.type === 'native' && scope.permissions.has('orders:write')
        ? allowedActions({
            status: order.status,
            payment: order.paymentStatus,
            fulfillment: order.fulfillmentStatus,
          })
        : [],
  };
}

/** Names only, for choosing who a manual order is for. */
export async function searchCustomers(
  scope: WorkspaceScope,
  query: { store: string; q?: string | undefined },
): Promise<CustomerOptions> {
  const store = await requireStore(scope, query.store);
  const rows = await scope.find(
    'Customer',
    {
      storeId: store._id,
      ...(query.q ? { displayName: mongoose.trusted(contains(query.q)) } : {}),
    },
    { sort: { displayName: 1, _id: 1 }, limit: 20 },
  );
  return { items: rows.map((row) => ({ id: String(row._id), name: row.displayName })) };
}
