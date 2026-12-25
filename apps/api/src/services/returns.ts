import mongoose, { type ClientSession } from 'mongoose';
import {
  allowedReturnActions,
  canBeReturned,
  formatMinor,
  RETURN_STATUSES,
  type Currency,
  type ReturnAction,
  type ReturnReason,
} from '@axis/commerce-domain';
import type { Permission, ReturnDetail, Returns, ReturnsQuery } from '@axis/contracts';
import { audit, runOnce, stale } from '../db/command';
import type { OrderDoc, ReturnDoc } from '../db/models';
import type { WorkspaceScope } from '../db/scope';
import { HttpError, notFound } from '../http/errors';
import { saveOrder } from './order-commands';
import { findOrder } from './orders';
import { amounts, priceFor, returnable, returnRow } from './return-view';
import { requireNative, requireStore } from './shared';
import { moveStock, openBalance } from './stock';

const { trusted } = mongoose;
const units = (n: number) => `${n} ${n === 1 ? 'unit' : 'units'}`;
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

const NEEDS: Record<ReturnAction, Permission> = {
  approve: 'returns:decide',
  reject: 'returns:decide',
  receive: 'returns:receive',
  complete: 'returns:decide',
};

export async function listReturns(scope: WorkspaceScope, query: ReturnsQuery): Promise<Returns> {
  const store = await requireStore(scope, query.store);
  const filter = { storeId: store._id };
  const wanted = query.status ? { ...filter, status: query.status } : filter;
  const [rows, counted] = await Promise.all([
    scope.aggregate<ReturnDoc & { order: OrderDoc }>('Return', wanted, [
      { $sort: { requestedAt: -1, _id: -1 } },
      { $skip: (query.page - 1) * query.limit },
      { $limit: query.limit },
      ...scope.join('Order', 'orderId', 'order'),
      // A join does not promise to keep the order.
      { $sort: { requestedAt: -1, _id: -1 } },
    ]),
    scope.aggregate<{ _id: string; n: number }>('Return', filter, [
      { $group: { _id: '$status', n: { $sum: 1 } } },
    ]),
  ]);
  const counts = Object.fromEntries(
    RETURN_STATUSES.map((status) => [status, counted.find((row) => row._id === status)?.n ?? 0]),
  ) as Returns['counts'];
  return {
    items: rows.map((row) => ({
      ...returnRow(row.order, row),
      order: { id: String(row.orderId), orderNo: row.order.orderNo },
      customer: row.order.customerName,
    })),
    total: query.status ? counts[query.status] : sum(Object.values(counts)),
    counts,
  };
}

export async function getReturn(scope: WorkspaceScope, id: string): Promise<ReturnDetail> {
  const entry = await scope.findOne('Return', { _id: id });
  if (!entry) throw notFound('Return not found.');
  const { order, store } = await findOrder(scope, String(entry.orderId));
  const [location, variants, history] = await Promise.all([
    entry.locationId ? scope.findOne('Location', { _id: entry.locationId }) : null,
    scope.find('Variant', { _id: trusted({ $in: entry.items.map((item) => item.variantId) }) }),
    scope.find(
      'AuditLog',
      { resourceType: 'return', resourceId: entry._id },
      { sort: { at: -1, _id: -1 } },
    ),
  ]);
  const refund = amounts(order, entry);
  return {
    ...returnRow(order, entry),
    version: entry.version,
    store: store.slug,
    order: {
      id: String(order._id),
      orderNo: order.orderNo,
      payment: order.paymentStatus,
      shippingMinor: order.shippingMinor,
    },
    customer: { id: String(order.customerId), name: order.customerName },
    note: entry.note ?? null,
    mode: 'simulated',
    items: entry.items.map((item) => ({
      variantId: String(item.variantId),
      productId: String(variants.find((v) => v._id.equals(item.variantId))?.productId ?? ''),
      sku: item.sku,
      title: item.title,
      quantity: item.quantity,
      restocked: item.restocked ?? null,
      damaged: item.damaged ?? null,
      amountMinor:
        refund.lines[order.items.findIndex((line) => line.variantId.equals(item.variantId))] ?? 0,
    })),
    location: location?.name ?? null,
    goodsMinor: refund.goodsMinor,
    taxMinor: refund.taxMinor,
    timeline: history.map((row) => ({
      id: String(row._id),
      summary: row.summary,
      actor: row.actorName,
      at: row.at.toISOString(),
    })),
    actions: allowedReturnActions(entry.status).filter((action) =>
      scope.permissions.has(NEEDS[action]),
    ),
  };
}

const note = (scope: WorkspaceScope, tx: ClientSession, id: unknown, step: string, text: string) =>
  audit(scope, tx, {
    action: `return.${step}`,
    resourceType: 'return',
    resourceId: id,
    summary: text,
  });

export async function requestReturn(
  scope: WorkspaceScope,
  key: string,
  orderId: string,
  input: {
    version: number;
    items: { variantId: string; quantity: number }[];
    reason: ReturnReason;
    note?: string | undefined;
  },
): Promise<string> {
  return runOnce(scope, key, `return.request:${orderId}`, input, async (tx) => {
    const { order, store } = await findOrder(scope, orderId, tx);
    requireNative(store);
    if (order.version !== input.version) throw stale();
    if (!canBeReturned({ status: order.status, payment: order.paymentStatus })) {
      throw new HttpError(
        409,
        'INVALID_TRANSITION',
        order.paymentStatus === 'simulatedRefunded'
          ? 'Everything in this order was already refunded.'
          : 'Only a completed and paid order can be returned.',
      );
    }
    const entries = await scope.find('Return', { orderId: order._id }, { tx });
    const free = returnable(order, entries);
    const items = input.items.map((wanted) => {
      const index = order.items.findIndex((line) => String(line.variantId) === wanted.variantId);
      const line = order.items[index];
      if (!line) throw notFound('This product is not part of the order.');
      const left = free[index] ?? 0;
      if (wanted.quantity > left) {
        const message = left
          ? `Only ${units(left)} of ${line.title} can still be returned.`
          : `Every unit of ${line.title} is already in a return.`;
        throw new HttpError(409, 'TOO_MANY', message, [{ path: `items.${index}`, message }]);
      }
      const { variantId, sku, title } = line;
      return { variantId, sku, title, quantity: wanted.quantity };
    });
    const total = sum(items.map((item) => item.quantity));
    const [id] = await scope.insert(
      'Return',
      [
        {
          storeId: order.storeId,
          orderId: order._id,
          returnNo: `${order.orderNo}-R${entries.length + 1}`,
          status: 'requested',
          reason: input.reason,
          note: input.note || null,
          mode: 'simulated',
          items,
          units: total,
          requestedAt: scope.now(),
        },
      ],
      tx,
    );
    // Moves the order on, so a second request made from the same page is refused.
    await saveOrder(scope, tx, order, {});
    await note(scope, tx, id, 'requested', `Return of ${units(total)} requested`);
    return String(id);
  });
}

/** Loads a return for a command and checks version and state. */
async function take(
  scope: WorkspaceScope,
  tx: ClientSession,
  id: string,
  version: number,
  action: ReturnAction,
): Promise<ReturnDoc> {
  const entry = await scope.findOne('Return', { _id: id }, tx);
  if (!entry) throw notFound('Return not found.');
  if (entry.version !== version) throw stale();
  if (!allowedReturnActions(entry.status).includes(action)) {
    throw new HttpError(
      409,
      'INVALID_TRANSITION',
      `This is not possible for a return that is ${entry.status}.`,
    );
  }
  return entry;
}

async function save(
  scope: WorkspaceScope,
  tx: ClientSession,
  entry: ReturnDoc,
  fields: Record<string, unknown>,
): Promise<void> {
  const saved = await scope.update(
    'Return',
    { _id: entry._id, version: entry.version },
    { $set: fields, $inc: { version: 1 } },
    tx,
  );
  if (!saved) throw stale();
}

export async function approveReturn(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: { version: number },
): Promise<string> {
  return runOnce(scope, key, `return.approve:${id}`, input, async (tx) => {
    const entry = await take(scope, tx, id, input.version, 'approve');
    await save(scope, tx, entry, { status: 'approved' });
    await note(scope, tx, entry._id, 'approved', 'Return approved');
    return id;
  });
}

export async function rejectReturn(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: { version: number; reason: string },
): Promise<string> {
  return runOnce(scope, key, `return.reject:${id}`, input, async (tx) => {
    const entry = await take(scope, tx, id, input.version, 'reject');
    await save(scope, tx, entry, { status: 'rejected' });
    await note(scope, tx, entry._id, 'rejected', `Return rejected: ${input.reason}`);
    return id;
  });
}

/** Good units go back into stock. Damaged ones are written down and never sold again. */
export async function receiveReturn(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: {
    version: number;
    locationId?: string | undefined;
    items: { variantId: string; restocked: number }[];
  },
): Promise<string> {
  return runOnce(scope, key, `return.receive:${id}`, input, async (tx) => {
    const entry = await take(scope, tx, id, input.version, 'receive');
    const said = new Map(input.items.map((item) => [item.variantId, item.restocked]));
    const known = entry.items.every((item) => said.has(String(item.variantId)));
    if (!known || said.size !== entry.items.length) {
      throw notFound('Name every product of this return, and no other.');
    }
    const items = entry.items.map((item, index) => {
      const restocked = said.get(String(item.variantId)) ?? 0;
      if (restocked > item.quantity) {
        const message = `Only ${units(item.quantity)} of ${item.title} came back.`;
        throw new HttpError(409, 'TOO_MANY', message, [{ path: `items.${index}`, message }]);
      }
      return { ...item, restocked, damaged: item.quantity - restocked };
    });
    const good = sum(items.map((item) => item.restocked));
    const location =
      good && input.locationId
        ? await scope.findOne('Location', { _id: input.locationId }, tx)
        : null;
    if (good && input.locationId && !location) throw notFound('Location not found.');
    if (good && !location?.active) {
      const message = 'Choose an active location for the units that go back to stock.';
      throw new HttpError(409, 'LOCATION_REQUIRED', message, [{ path: 'locationId', message }]);
    }
    for (const item of items) {
      if (!item.restocked || !location) continue;
      const { variantId, restocked } = item;
      const at = { storeId: entry.storeId, variantId, locationId: location._id };
      await moveStock(scope, tx, {
        balance: await openBalance(scope, tx, at),
        type: 'returned',
        change: { onHand: restocked, reserved: 0 },
        orderId: entry.orderId,
      });
    }
    await save(scope, tx, entry, { status: 'received', items, locationId: location?._id ?? null });
    const damaged = entry.units - good;
    const parts = [
      good && `${units(good)} back in stock at ${location?.name}`,
      damaged && `${units(damaged)} damaged`,
    ].filter(Boolean);
    await note(scope, tx, entry._id, 'received', `Goods received: ${parts.join(', ')}`);
    return id;
  });
}

/** Records the simulated refund on the return and on its order, both or neither. */
export async function completeReturn(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: { version: number; refundMinor: number },
): Promise<string> {
  return runOnce(scope, key, `return.complete:${id}`, input, async (tx) => {
    const entry = await take(scope, tx, id, input.version, 'complete');
    const { order } = await findOrder(scope, String(entry.orderId), tx);
    const payment = await scope.findOne('Payment', { orderId: order._id }, tx);
    if (payment?.state !== 'simulatedPaid') throw new Error(`No payment for ${order.orderNo}`);
    const refund = priceFor(order, entry.items);
    if (refund.refundMinor !== input.refundMinor) {
      throw new HttpError(
        409,
        'REFUND_CHANGED',
        'The amount changed because another return of this order was completed. Check it again.',
      );
    }
    const given = (variantId: mongoose.Types.ObjectId) =>
      refund.lines[order.items.findIndex((line) => line.variantId.equals(variantId))] ?? 0;
    const refundedMinor = (order.refundedMinor ?? 0) + refund.refundMinor;
    // Only possible if the records disagree. Stop rather than give back too much.
    if (refundedMinor > payment.amountMinor) throw new Error(`Refund too high: ${order.orderNo}`);
    await save(scope, tx, entry, {
      status: 'completed',
      items: entry.items.map((item) => ({ ...item, amountMinor: given(item.variantId) })),
      goodsMinor: refund.goodsMinor,
      taxMinor: refund.taxMinor,
    });
    await saveOrder(scope, tx, order, {
      items: order.items.map((line, i) => ({
        ...line,
        returnedQuantity:
          (line.returnedQuantity ?? 0) +
          (entry.items.find((item) => item.variantId.equals(line.variantId))?.quantity ?? 0),
        returnedMinor: (line.returnedMinor ?? 0) + (refund.lines[i] ?? 0),
      })),
      returnedMinor: (order.returnedMinor ?? 0) + refund.goodsMinor,
      refundedMinor,
      // Goods that were free give nothing back, so the payment stays as it was.
      ...(refund.refundMinor > 0 && {
        paymentStatus:
          refundedMinor === payment.amountMinor ? 'simulatedRefunded' : 'simulatedPartRefund',
      }),
    });
    const amount = formatMinor(refund.refundMinor, order.currency as Currency);
    await note(
      scope,
      tx,
      entry._id,
      'completed',
      `Simulated refund of ${amount} recorded. No money moved`,
    );
    return id;
  });
}
