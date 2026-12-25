import mongoose from 'mongoose';
import { z } from 'zod';
import type { OrderRow, Orders, OrdersQuery } from '@axis/contracts';
import type { OrderDoc } from '../db/models';
import type { WorkspaceScope } from '../db/scope';
import { HttpError } from '../http/errors';
import { lateBefore, openOrdersFilter, requireStore } from './dashboard';

const cursorSchema = z.tuple([z.iso.datetime(), z.string().regex(/^[0-9a-f]{24}$/)]);

function encodeCursor(order: OrderDoc): string {
  return Buffer.from(JSON.stringify([order.orderedAt, order._id])).toString('base64url');
}

function decodeCursor(value: string): { at: Date; id: mongoose.Types.ObjectId } {
  try {
    const [at, id] = cursorSchema.parse(JSON.parse(Buffer.from(value, 'base64url').toString()));
    return { at: new Date(at), id: new mongoose.Types.ObjectId(id) };
  } catch {
    throw new HttpError(400, 'INVALID_CURSOR', 'This page link is no longer valid.');
  }
}

export async function listOrders(scope: WorkspaceScope, query: OrdersQuery): Promise<Orders> {
  const store = await requireStore(scope, query.store);
  const filter = {
    open: openOrdersFilter(store),
    late: { ...openOrdersFilter(store), orderedAt: { $lte: lateBefore(scope) } },
    unpaid: { storeId: store._id, status: 'confirmed', paymentStatus: 'unpaid' },
    all: { storeId: store._id },
  }[query.queue ?? 'all'];

  const after = query.cursor ? decodeCursor(query.cursor) : null;
  const rows = await scope.aggregate<OrderDoc & { channel: { name: string } }>('Order', filter, [
    ...(after
      ? [
          {
            $match: {
              $or: [
                { orderedAt: { $lt: after.at } },
                { orderedAt: after.at, _id: { $lt: after.id } },
              ],
            },
          },
        ]
      : []),
    { $sort: { orderedAt: -1, _id: -1 } },
    { $limit: query.limit + 1 },
    ...scope.join('Channel', 'channelId', 'channel'),
    // A join does not promise to keep the order.
    { $sort: { orderedAt: -1, _id: -1 } },
  ]);
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    items: page.map((order) => ({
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
    })),
    nextCursor: rows.length > query.limit && last ? encodeCursor(last) : null,
  };
}
