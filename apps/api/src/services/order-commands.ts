import { createHash } from 'node:crypto';
import mongoose, { type ClientSession } from 'mongoose';
import {
  allowedActions,
  formatMinor,
  priceOrder,
  repriceKept,
  type Currency,
  type OrderAction,
} from '@axis/commerce-domain';
import type { Quote } from '@axis/contracts';
import { audit, runOnce, stale } from '../db/command';
import type { BalanceDoc, OrderDoc, StoreDoc, VariantDoc } from '../db/models';
import type { WorkspaceScope } from '../db/scope';
import { HttpError, notFound } from '../http/errors';
import { findOrder } from './orders';
import { moveStock } from './stock';
import { requireNative, requireStore } from './shared';

export type Line = { variantId: string; quantity: number };
export interface Basket {
  items: Line[];
  discountPercent: number;
}
const { trusted } = mongoose;
const units = (n: number) => `${n} ${n === 1 ? 'unit' : 'units'}`;
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** Loads what is being bought and prices it from the catalogue. */
async function priceBasket(
  scope: WorkspaceScope,
  store: StoreDoc,
  basket: Basket,
  tx?: ClientSession,
) {
  const options = tx ? { tx } : {};
  const variants = await scope.find(
    'Variant',
    { storeId: store._id, _id: trusted({ $in: basket.items.map((item) => item.variantId) }) },
    options,
  );
  const products = await scope.find(
    'Product',
    { storeId: store._id, _id: trusted({ $in: variants.map((v) => v.productId) }) },
    options,
  );
  const lines = basket.items.map((item, index) => {
    const variant = variants.find((v) => String(v._id) === item.variantId);
    const product = variant && products.find((p) => p._id.equals(variant.productId));
    if (!variant || !product) throw notFound('Product not found.');
    if (variant.status !== 'active' || product.status !== 'active') {
      const message = `${product.title} is archived and cannot be sold.`;
      throw new HttpError(409, 'ARCHIVED', message, [{ path: `items.${index}`, message }]);
    }
    return {
      variant,
      quantity: item.quantity,
      title: variant.label ? `${product.title}, ${variant.label}` : product.title,
    };
  });
  const priced = priceOrder({
    lines: lines.map((line) => ({
      unitPriceMinor: line.variant.priceMinor,
      quantity: line.quantity,
    })),
    discountPercent: basket.discountPercent,
    shippingMinor: store.shippingMinor,
    taxBasisPoints: store.taxBasisPoints,
  });
  return { lines, priced };
}

/** Active places holding a variant, in the order stock is taken from them. */
export async function stockPlaces(
  scope: WorkspaceScope,
  variants: VariantDoc[],
  tx?: ClientSession,
) {
  const options = tx ? { tx } : {};
  const locations = await scope.find(
    'Location',
    { active: true },
    { ...options, sort: { priority: 1, _id: 1 } },
  );
  const balances = await scope.find(
    'InventoryBalance',
    { variantId: trusted({ $in: variants.map((v) => v._id) }) },
    options,
  );
  return (variant: VariantDoc): BalanceDoc[] =>
    locations.flatMap((location) =>
      balances.filter((b) => b.variantId.equals(variant._id) && b.locationId.equals(location._id)),
    );
}

export const mostAvailable = (places: BalanceDoc[]) =>
  Math.max(0, ...places.map((b) => b.onHand - b.reserved));

/** Prices and availability without saving anything. */
export async function quoteOrder(
  scope: WorkspaceScope,
  input: Basket & { store: string },
): Promise<Quote> {
  const store = await requireStore(scope, input.store);
  requireNative(store);
  const { lines, priced } = await priceBasket(scope, store, input);
  const places = await stockPlaces(
    scope,
    lines.map((line) => line.variant),
  );
  const items = lines.map((line, i) => ({
    variantId: String(line.variant._id),
    sku: line.variant.sku,
    title: line.title,
    quantity: line.quantity,
    unitPriceMinor: line.variant.priceMinor,
    lineMinor: priced.lines[i]?.lineMinor ?? 0,
    available: mostAvailable(places(line.variant)),
  }));
  return {
    currency: store.currency as Currency,
    items,
    merchandiseMinor: priced.merchandiseMinor,
    discountMinor: priced.discountMinor,
    shippingMinor: priced.shippingMinor,
    taxMinor: priced.taxMinor,
    totalMinor: priced.totalMinor,
    canConfirm: items.every((item) => item.available >= item.quantity),
  };
}

function orderFields(
  { lines, priced }: Awaited<ReturnType<typeof priceBasket>>,
  discountPercent: number,
) {
  return {
    items: lines.map((line, i) => ({
      variantId: line.variant._id,
      sku: line.variant.sku,
      title: line.title,
      quantity: line.quantity,
      unitPriceMinor: line.variant.priceMinor,
      lineMinor: priced.lines[i]?.lineMinor,
      discountMinor: priced.lines[i]?.discountMinor,
      fulfilledQuantity: 0,
      cancelledQuantity: 0,
    })),
    units: sum(lines.map((line) => line.quantity)),
    discountPercent,
    merchandiseMinor: priced.merchandiseMinor,
    discountMinor: priced.discountMinor,
    shippingMinor: priced.shippingMinor,
    taxMinor: priced.taxMinor,
    totalMinor: priced.totalMinor,
  };
}

/** Holds every line of an order, or throws and holds nothing. */
async function reserveOrder(
  scope: WorkspaceScope,
  tx: ClientSession,
  order: { _id: mongoose.Types.ObjectId; storeId: mongoose.Types.ObjectId },
  lines: { variant: VariantDoc; quantity: number; title: string }[],
): Promise<void> {
  const places = await stockPlaces(
    scope,
    lines.map((line) => line.variant),
    tx,
  );
  const short: { path: string; message: string }[] = [];
  for (const [index, line] of lines.entries()) {
    const options = places(line.variant);
    const balance = options.find((b) => b.onHand - b.reserved >= line.quantity);
    if (!balance) {
      const left = mostAvailable(options);
      short.push({
        path: `items.${index}`,
        message: left
          ? `Only ${units(left)} of ${line.title} can be sent from one location.`
          : `${line.title} is out of stock.`,
      });
      continue;
    }
    const change = { onHand: 0, reserved: line.quantity };
    await moveStock(scope, tx, { balance, type: 'reserved', change, orderId: order._id });
    await scope.insert(
      'Reservation',
      [
        {
          storeId: order.storeId,
          orderId: order._id,
          variantId: line.variant._id,
          locationId: balance.locationId,
          quantity: line.quantity,
          fulfilledQuantity: 0,
          releasedQuantity: 0,
        },
      ],
      tx,
    );
  }
  if (short.length) {
    throw new HttpError(409, 'INSUFFICIENT_STOCK', short.map((s) => s.message).join(' '), short);
  }
}

async function requireCustomer(
  scope: WorkspaceScope,
  tx: ClientSession,
  store: StoreDoc,
  id: string,
) {
  const customer = await scope.findOne('Customer', { _id: id, storeId: store._id }, tx);
  if (!customer) throw notFound('Customer not found.');
  return { customerId: customer._id, customerName: customer.displayName };
}

/**
 * Saves a new order, manual or from the shop. Both take their number, prices
 * and stock from here, so there is one set of rules.
 */
export async function insertOrder(
  scope: WorkspaceScope,
  tx: ClientSession,
  order: {
    store: StoreDoc;
    channel: 'manual' | 'storefront' | 'csv';
    customer: { customerId: mongoose.Types.ObjectId; customerName: string };
    basket: Basket;
    confirm: boolean;
    /** Refuses the order when the buyer was shown another total. */
    expectedTotalMinor?: number;
    /** Where an order from a file comes from and when it was placed. */
    imported?: { externalId: string; orderedAt: Date };
  },
): Promise<{ _id: mongoose.Types.ObjectId; currency: Currency; totalMinor: number }> {
  const { store, confirm } = order;
  const basket = await priceBasket(scope, store, order.basket, tx);
  const { totalMinor } = basket.priced;
  if (order.expectedTotalMinor !== undefined && order.expectedTotalMinor !== totalMinor) {
    throw new HttpError(
      409,
      'PRICES_CHANGED',
      'The total has changed. Check the new amount and order again.',
    );
  }
  const channel = await scope.findOne('Channel', { storeId: store._id, type: order.channel }, tx);
  const counter = await scope.update(
    'Counter',
    { storeId: store._id },
    { $inc: { orderNumber: 1 } },
    tx,
  );
  if (!channel || !counter) {
    throw new HttpError(409, 'NOT_CONFIGURED', 'This store does not take these orders.');
  }
  const [orderId] = await scope.insert(
    'Order',
    [
      {
        storeId: store._id,
        channelId: channel._id,
        ...order.customer,
        orderNo: `${counter.prefix}-${counter.orderNumber}`,
        status: confirm ? 'confirmed' : 'draft',
        paymentStatus: 'unpaid',
        fulfillmentStatus: 'unfulfilled',
        currency: store.currency,
        ...orderFields(basket, order.basket.discountPercent),
        orderedAt: scope.now(),
        ...order.imported,
      },
    ],
    tx,
  );
  const _id = orderId as mongoose.Types.ObjectId;
  if (confirm) await reserveOrder(scope, tx, { _id, storeId: store._id }, basket.lines);
  await audit(scope, tx, {
    action: confirm ? 'order.confirmed' : 'order.drafted',
    resourceType: 'order',
    resourceId: _id,
    summary: order.imported
      ? 'Imported from a file and stock reserved'
      : confirm
        ? 'Order placed and stock reserved'
        : 'Draft saved',
  });
  return { _id, currency: store.currency as Currency, totalMinor };
}

export async function createOrder(
  scope: WorkspaceScope,
  key: string,
  input: Basket & { store: string; customerId: string; confirm: boolean },
): Promise<string> {
  const store = await requireStore(scope, input.store);
  requireNative(store);
  return runOnce(scope, key, 'order.create', input, async (tx) => {
    const customer = await requireCustomer(scope, tx, store, input.customerId);
    const { confirm } = input;
    const order = { store, channel: 'manual', customer, basket: input, confirm } as const;
    return (await insertOrder(scope, tx, order))._id;
  });
}

/** One simulated payment for the whole order. A unique index refuses a second one. */
export async function insertPayment(
  scope: WorkspaceScope,
  tx: ClientSession,
  order: { _id: mongoose.Types.ObjectId; currency: string; totalMinor: number },
): Promise<void> {
  await scope.insert(
    'Payment',
    [
      {
        orderId: order._id,
        mode: 'simulated',
        state: 'simulatedPaid',
        currency: order.currency,
        amountMinor: order.totalMinor,
        at: scope.now(),
      },
    ],
    tx,
  );
  await scope.update('Order', { _id: order._id }, { $set: { paymentStatus: 'simulatedPaid' } }, tx);
  await audit(scope, tx, {
    action: 'order.paid',
    resourceType: 'order',
    resourceId: order._id,
    summary: `Simulated payment of ${formatMinor(order.totalMinor, order.currency as Currency)} recorded`,
  });
}

/** Loads an order for a command and checks source, version and state. */
async function takeOrder(
  scope: WorkspaceScope,
  tx: ClientSession,
  id: string,
  version: number,
  action: OrderAction,
): Promise<{ order: OrderDoc; store: StoreDoc }> {
  const found = await findOrder(scope, id, tx);
  requireNative(found.store);
  const { order } = found;
  if (order.version !== version) throw stale();
  const state = {
    status: order.status,
    payment: order.paymentStatus,
    fulfillment: order.fulfillmentStatus,
  };
  if (!allowedActions(state).includes(action)) {
    const unpaid = action === 'fulfill' && order.status === 'confirmed';
    throw new HttpError(
      409,
      unpaid ? 'PAYMENT_REQUIRED' : 'INVALID_TRANSITION',
      unpaid
        ? 'Record the payment before sending this order.'
        : `This is not possible for ${order.status === 'draft' ? 'a draft' : `a ${order.status} order`}.`,
    );
  }
  return found;
}

/** Saves an order only if nobody changed it in the meantime. */
export async function saveOrder(
  scope: WorkspaceScope,
  tx: ClientSession,
  order: OrderDoc,
  fields: Record<string, unknown>,
): Promise<void> {
  const saved = await scope.update(
    'Order',
    { _id: order._id, version: order.version },
    { $set: fields, $inc: { version: 1 } },
    tx,
  );
  if (!saved) throw stale();
}

export async function editDraft(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: Basket & { customerId: string; version: number },
): Promise<string> {
  return runOnce(scope, key, `order.edit:${id}`, input, async (tx) => {
    const { order, store } = await takeOrder(scope, tx, id, input.version, 'edit');
    const basket = await priceBasket(scope, store, input, tx);
    const customer = await requireCustomer(scope, tx, store, input.customerId);
    await saveOrder(scope, tx, order, {
      ...customer,
      ...orderFields(basket, input.discountPercent),
    });
    await audit(scope, tx, {
      action: 'order.edited',
      resourceType: 'order',
      resourceId: order._id,
      summary: 'Draft changed',
    });
    return id;
  });
}

export async function confirmDraft(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: { version: number },
): Promise<string> {
  return runOnce(scope, key, `order.confirm:${id}`, input, async (tx) => {
    const { order, store } = await takeOrder(scope, tx, id, input.version, 'confirm');
    const basket = await priceBasket(
      scope,
      store,
      {
        items: order.items.map((i) => ({ variantId: String(i.variantId), quantity: i.quantity })),
        discountPercent: order.discountPercent,
      },
      tx,
    );
    // Never confirm a total nobody has seen.
    if (basket.priced.totalMinor !== order.totalMinor) {
      throw new HttpError(
        409,
        'PRICES_CHANGED',
        'Prices changed since this draft was saved. Open it with Edit and save it to use the new prices.',
      );
    }
    await reserveOrder(scope, tx, order, basket.lines);
    await saveOrder(scope, tx, order, { status: 'confirmed', orderedAt: scope.now() });
    await audit(scope, tx, {
      action: 'order.confirmed',
      resourceType: 'order',
      resourceId: order._id,
      summary: 'Order placed and stock reserved',
    });
    return id;
  });
}

export async function recordPayment(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: { version: number },
): Promise<string> {
  return runOnce(scope, key, `order.pay:${id}`, input, async (tx) => {
    const { order } = await takeOrder(scope, tx, id, input.version, 'pay');
    await saveOrder(scope, tx, order, {});
    await insertPayment(scope, tx, order);
    return id;
  });
}

/** Moves held stock out for good (sent) or back to available (released). */
async function settleReservation(
  scope: WorkspaceScope,
  tx: ClientSession,
  order: OrderDoc,
  variantId: mongoose.Types.ObjectId,
  quantity: number,
  how: 'fulfilled' | 'released',
): Promise<void> {
  const reservation = await scope.findOne('Reservation', { orderId: order._id, variantId }, tx);
  const held =
    reservation &&
    reservation.quantity - reservation.fulfilledQuantity - reservation.releasedQuantity;
  const balance =
    reservation &&
    (await scope.findOne(
      'InventoryBalance',
      { storeId: order.storeId, variantId, locationId: reservation.locationId },
      tx,
    ));
  const moved =
    balance &&
    held !== null &&
    held >= quantity &&
    (await moveStock(scope, tx, {
      balance,
      type: how,
      change: { onHand: how === 'fulfilled' ? -quantity : 0, reserved: -quantity },
      orderId: order._id,
    }));
  // Only possible if the records disagree. Stop rather than guess.
  if (!moved) throw new Error(`Reservation mismatch on order ${order.orderNo}`);
  const field = how === 'fulfilled' ? 'fulfilledQuantity' : 'releasedQuantity';
  await scope.update('Reservation', { _id: reservation._id }, { $inc: { [field]: quantity } }, tx);
}

export async function fulfillOrder(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: { version: number; items: Line[] },
): Promise<string> {
  return runOnce(scope, key, `order.fulfill:${id}`, input, async (tx) => {
    const { order } = await takeOrder(scope, tx, id, input.version, 'fulfill');
    const sending = new Map(input.items.map((item) => [item.variantId, item.quantity]));
    const known = new Set(order.items.map((item) => String(item.variantId)));
    if ([...sending.keys()].some((variantId) => !known.has(variantId))) {
      throw notFound('This product is not part of the order.');
    }
    const items = order.items.map((item, index) => {
      const quantity = sending.get(String(item.variantId)) ?? 0;
      const remaining = item.quantity - item.fulfilledQuantity - item.cancelledQuantity;
      if (quantity > remaining) {
        const message = `Only ${units(remaining)} of ${item.title} left to send.`;
        throw new HttpError(409, 'TOO_MANY', message, [{ path: `items.${index}`, message }]);
      }
      return { ...item, fulfilledQuantity: item.fulfilledQuantity + quantity };
    });
    for (const item of order.items) {
      const quantity = sending.get(String(item.variantId));
      if (quantity) {
        await settleReservation(scope, tx, order, item.variantId, quantity, 'fulfilled');
      }
    }
    const sent = order.items.flatMap((item) => {
      const quantity = sending.get(String(item.variantId));
      return quantity ? [{ variantId: item.variantId, title: item.title, quantity }] : [];
    });
    const code = createHash('sha256').update(`${id}:${key}`).digest('hex').slice(0, 8);
    const trackingRef = `SIM-${code.toUpperCase()}`;
    await scope.insert(
      'Fulfillment',
      [{ orderId: order._id, items: sent, trackingRef, at: scope.now() }],
      tx,
    );
    const done = items.every(
      (item) => item.fulfilledQuantity + item.cancelledQuantity === item.quantity,
    );
    await saveOrder(scope, tx, order, {
      items,
      fulfillmentStatus: done ? 'fulfilled' : 'partiallyFulfilled',
      status: done ? 'completed' : 'confirmed',
    });
    const total = sum(sent.map((line) => line.quantity));
    await audit(scope, tx, {
      action: 'order.fulfilled',
      resourceType: 'order',
      resourceId: order._id,
      summary: `${units(total)} sent, ${done ? 'order completed' : 'more to follow'}`,
    });
    return id;
  });
}

/**
 * Before anything is sent this cancels the order. Afterwards it closes the open
 * lines, keeps what was sent and completes the order at the lower total.
 */
export async function cancelOrder(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: { version: number; reason: string },
): Promise<string> {
  return runOnce(scope, key, `order.cancel:${id}`, input, async (tx) => {
    const { order, store } = await takeOrder(scope, tx, id, input.version, 'cancel');
    const open = order.items.map(
      (item) => item.quantity - item.fulfilledQuantity - item.cancelledQuantity,
    );
    if (order.status === 'confirmed') {
      for (const [i, item] of order.items.entries()) {
        const quantity = open[i] ?? 0;
        if (quantity) {
          await settleReservation(scope, tx, order, item.variantId, quantity, 'released');
        }
      }
    }
    const partly = order.fulfillmentStatus === 'partiallyFulfilled';
    if (partly) {
      const kept = repriceKept(
        order.items.map((item) => ({ ...item, kept: item.fulfilledQuantity })),
        order.shippingMinor,
        store.taxBasisPoints,
      );
      await saveOrder(scope, tx, order, {
        items: order.items.map((item, i) => ({
          ...item,
          ...kept.lines[i],
          cancelledQuantity: item.cancelledQuantity + (open[i] ?? 0),
        })),
        units: sum(order.items.map((item) => item.fulfilledQuantity)),
        merchandiseMinor: kept.merchandiseMinor,
        discountMinor: kept.discountMinor,
        taxMinor: kept.taxMinor,
        totalMinor: kept.totalMinor,
        status: 'completed',
        fulfillmentStatus: 'fulfilled',
      });
    } else {
      await scope.update('Payment', { orderId: order._id }, { $set: { state: 'voided' } }, tx);
      await saveOrder(scope, tx, order, { status: 'cancelled', paymentStatus: 'voided' });
    }
    await audit(scope, tx, {
      action: 'order.cancelled',
      resourceType: 'order',
      resourceId: order._id,
      summary: `${partly ? `Remaining ${units(sum(open))} cancelled` : 'Order cancelled'}: ${input.reason}`,
    });
    return id;
  });
}

export async function addNote(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: { body: string },
): Promise<string> {
  return runOnce(scope, key, `order.note:${id}`, input, async (tx) => {
    // Notes stay in AXIS, so imported orders accept them too.
    const { order } = await findOrder(scope, id, tx);
    const { id: authorId, name: authorName } = scope.actor;
    await scope.insert(
      'Note',
      [{ orderId: order._id, body: input.body, authorId, authorName, at: scope.now() }],
      tx,
    );
    return id;
  });
}
