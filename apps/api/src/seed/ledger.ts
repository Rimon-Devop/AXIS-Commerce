import type { Types } from 'mongoose';
import {
  changeStock,
  formatMinor,
  priceReturn,
  type MovementType,
  type ReturnReason,
  type ReturnStatus,
  type Stock,
} from '@axis/commerce-domain';
import type { SeedOrder } from './data';

const HOUR = 3_600_000;
const MINUTE = 60_000;
const DAY = 24 * HOUR;

/**
 * The returns of a seeded shop. Each belongs to the newest completed order that is
 * at least this many days old, and to no other return.
 */
const RETURNS: {
  days: number;
  status: ReturnStatus;
  reason: ReturnReason;
  note?: string;
  rejected?: string;
  damaged?: true;
}[] = [
  { days: 3, status: 'requested', reason: 'changedMind' },
  {
    days: 4,
    status: 'requested',
    reason: 'notAsDescribed',
    note: 'Customer expected a darker finish.',
  },
  { days: 6, status: 'approved', reason: 'wrongItem' },
  { days: 9, status: 'received', reason: 'changedMind' },
  { days: 12, status: 'completed', reason: 'changedMind' },
  { days: 15, status: 'rejected', reason: 'other', rejected: 'The item shows signs of use' },
  {
    days: 19,
    status: 'completed',
    reason: 'damaged',
    note: 'Photo of the broken rim received.',
    damaged: true,
  },
];

export type Row = Record<string, unknown> & { _id: Types.ObjectId };
export interface Person {
  _id: Types.ObjectId;
  name: string;
}
interface Balance extends Row, Stock {
  variantId: Types.ObjectId;
  locationId: Types.ObjectId;
  reorderPoint: number;
}
interface LedgerPlan {
  workspaceId: Types.ObjectId;
  storeId: Types.ObjectId;
  imported: boolean;
  /** How many of the returns below this store has. */
  returns: number;
  manualChannelId: Types.ObjectId;
  startedAt: Date;
  endedAt: Date;
  orders: SeedOrder[];
  balances: Balance[];
  products: Row[];
  place: (locationId: Types.ObjectId) => string;
  operations: Person;
  stockkeeper: Person;
  oid: (name: string) => Types.ObjectId;
  int: (min: number, max: number) => number;
}
export interface Ledger {
  movements: Row[];
  reservations: Row[];
  fulfillments: Row[];
  payments: Row[];
  returns: Row[];
  audits: Row[];
}

interface Event extends Stock {
  at: Date;
  type: MovementType;
  by: Person | null;
  orderId?: Types.ObjectId;
  reason?: string;
}

/**
 * Tells the story behind the seeded orders and balances: opening stock, then
 * every reservation, release and shipment, ending exactly at the seeded balance.
 */
export function buildLedger(plan: LedgerPlan): Ledger {
  const { workspaceId, storeId, oid, operations, stockkeeper } = plan;
  const base = { workspaceId, storeId };
  const ledger: Ledger = {
    movements: [],
    reservations: [],
    fulfillments: [],
    payments: [],
    returns: [],
    audits: [],
  };
  const events = new Map<string, Event[]>(plan.balances.map((b) => [String(b.variantId), []]));
  const happened = (variantId: Types.ObjectId, event: Event) =>
    events.get(String(variantId))?.push(event);

  const audit = (
    resourceType: string,
    resourceId: Types.ObjectId,
    action: string,
    summary: string,
    at: Date,
    by: Person | null,
  ) =>
    ledger.audits.push({
      _id: oid(`audit:${String(resourceId)}:${action}`),
      workspaceId,
      actorId: by?._id ?? null,
      actorName: by?.name ?? 'System',
      action,
      resourceType,
      resourceId,
      summary,
      at,
    });

  for (const product of plan.products) {
    audit(
      'product',
      product._id,
      'product.created',
      plan.imported ? 'Imported from the source store' : 'Product added',
      plan.startedAt,
      plan.imported ? null : stockkeeper,
    );
  }

  /** Orders and what happens to them after they were sent. */
  const stories = new Map<SeedOrder, (typeof RETURNS)[number]>();
  for (const story of RETURNS.slice(0, plan.returns)) {
    const order = plan.orders.findLast(
      (candidate) =>
        candidate.status === 'completed' &&
        !stories.has(candidate) &&
        plan.endedAt.getTime() - candidate.orderedAt.getTime() >= story.days * DAY,
    );
    if (order) stories.set(order, story);
  }

  for (const order of plan.orders) {
    const id = order._id;
    const at = order.orderedAt;
    if (plan.imported) {
      audit('order', id, 'order.imported', 'Imported from the source store', at, null);
      continue;
    }
    const by = order.channelId.equals(plan.manualChannelId) ? operations : null;
    // Later steps always fit between the order and the end of the dataset.
    const room = plan.endedAt.getTime() - at.getTime();
    const later = (hours: number) =>
      new Date(at.getTime() + Math.max(2 * MINUTE, Math.min(hours * HOUR, room * 0.8)));
    const doneAt = later(plan.int(5, 40));
    const cancelled = order.status === 'cancelled';
    audit('order', id, 'order.confirmed', 'Order placed and stock reserved', at, by);

    if (order.paymentStatus !== 'unpaid') {
      const paidAt = new Date(at.getTime() + MINUTE);
      ledger.payments.push({
        _id: oid(`payment:${String(id)}`),
        workspaceId,
        orderId: id,
        mode: 'simulated',
        state: cancelled ? 'voided' : 'simulatedPaid',
        currency: order.currency,
        amountMinor: order.totalMinor,
        at: paidAt,
      });
      audit('order', id, 'order.paid', 'Simulated payment recorded', paidAt, by);
    }

    for (const item of order.items) {
      const balance = plan.balances.find((b) => b.variantId.equals(item.variantId)) as Balance;
      happened(item.variantId, {
        at,
        type: 'reserved',
        by,
        orderId: id,
        onHand: 0,
        reserved: item.quantity,
      });
      if (item.fulfilledQuantity) {
        happened(item.variantId, {
          at: doneAt,
          type: 'fulfilled',
          by: operations,
          orderId: id,
          onHand: -item.fulfilledQuantity,
          reserved: -item.fulfilledQuantity,
        });
      }
      if (cancelled) {
        happened(item.variantId, {
          at: doneAt,
          type: 'released',
          by: operations,
          orderId: id,
          onHand: 0,
          reserved: -item.quantity,
        });
      }
      ledger.reservations.push({
        _id: oid(`reservation:${String(id)}:${item.sku}`),
        ...base,
        orderId: id,
        variantId: item.variantId,
        locationId: balance.locationId,
        quantity: item.quantity,
        fulfilledQuantity: item.fulfilledQuantity,
        releasedQuantity: cancelled ? item.quantity : 0,
      });
    }

    const sent = order.items.filter((item) => item.fulfilledQuantity > 0);
    if (sent.length) {
      const shipment = oid(`fulfillment:${String(id)}`);
      ledger.fulfillments.push({
        _id: shipment,
        workspaceId,
        orderId: id,
        items: sent.map(({ variantId, title, fulfilledQuantity: quantity }) => ({
          variantId,
          title,
          quantity,
        })),
        trackingRef: `SIM-${String(shipment).slice(0, 8).toUpperCase()}`,
        at: doneAt,
      });
      const units = sent.reduce((sum, item) => sum + item.fulfilledQuantity, 0);
      const rest = order.status === 'completed' ? 'order completed' : 'more to follow';
      const summary = `${units} ${units === 1 ? 'unit' : 'units'} sent, ${rest}`;
      audit('order', id, 'order.fulfilled', summary, doneAt, operations);
    }
    const story = stories.get(order);
    // One unit of the first line comes back.
    const line = order.items[0];
    if (story && line) {
      const returnId = oid(`return:${String(id)}`);
      const left = plan.endedAt.getTime() - doneAt.getTime();
      const after = (part: number) => new Date(doneAt.getTime() + left * part);
      const step = (name: string, summary: string, part: number, who: Person) =>
        audit('return', returnId, `return.${name}`, summary, after(part), who);
      const reached = (...states: ReturnStatus[]) => states.includes(story.status);
      const arrived = reached('received', 'completed');
      const restocked = story.damaged ? 0 : 1;
      const { locationId } = plan.balances.find((b) =>
        b.variantId.equals(line.variantId),
      ) as Balance;
      const refund = priceReturn(
        order.items.map((item) => ({
          sold: item.quantity,
          netMinor: item.lineMinor - item.discountMinor,
          returnedBefore: 0,
          returning: item === line ? 1 : 0,
        })),
        order.taxMinor,
      );
      const done = story.status === 'completed';
      step('requested', 'Return of 1 unit requested', 0.3, operations);
      if (story.rejected) step('rejected', `Return rejected: ${story.rejected}`, 0.4, operations);
      if (reached('approved') || arrived) step('approved', 'Return approved', 0.4, operations);
      if (arrived) {
        const where = restocked
          ? `1 unit back in stock at ${plan.place(locationId)}`
          : '1 unit damaged';
        step('received', `Goods received: ${where}`, 0.7, stockkeeper);
        if (restocked) {
          happened(line.variantId, {
            at: after(0.7),
            type: 'returned',
            by: stockkeeper,
            orderId: id,
            onHand: 1,
            reserved: 0,
          });
        }
      }
      if (done) {
        const amount = formatMinor(refund.refundMinor, order.currency);
        step(
          'completed',
          `Simulated refund of ${amount} recorded. No money moved`,
          0.75,
          operations,
        );
        line.returnedQuantity = 1;
        line.returnedMinor = refund.goodsMinor;
        order.returnedMinor = refund.goodsMinor;
        order.refundedMinor = refund.refundMinor;
        order.paymentStatus = 'simulatedPartRefund';
      }
      ledger.returns.push({
        _id: returnId,
        ...base,
        orderId: id,
        returnNo: `${order.orderNo}-R1`,
        status: story.status,
        reason: story.reason,
        note: story.note ?? null,
        mode: 'simulated',
        items: [
          {
            variantId: line.variantId,
            sku: line.sku,
            title: line.title,
            quantity: 1,
            restocked: arrived ? restocked : null,
            damaged: arrived ? 1 - restocked : null,
            amountMinor: done ? refund.goodsMinor : 0,
          },
        ],
        units: 1,
        locationId: arrived && restocked ? locationId : null,
        goodsMinor: done ? refund.goodsMinor : 0,
        taxMinor: done ? refund.taxMinor : 0,
        requestedAt: after(0.3),
      });
    }
    if (cancelled) {
      const summary = 'Order cancelled: Customer changed their mind';
      audit('order', id, 'order.cancelled', summary, doneAt, operations);
    }
  }

  plan.balances.forEach((balance, index) => {
    const story = events.get(String(balance.variantId)) ?? [];
    const middle = new Date((plan.startedAt.getTime() + plan.endedAt.getTime()) / 2);
    const sold = -story.reduce((sum, event) => sum + event.onHand, 0);
    // Some products were restocked half way.
    if (!plan.imported && index % 3 === 0 && sold > 3) {
      happened(balance.variantId, {
        at: new Date(middle.getTime() + index * 7 * MINUTE),
        type: 'received',
        by: stockkeeper,
        reason: 'Supplier delivery',
        onHand: Math.floor((sold + balance.onHand) / 2),
        reserved: 0,
      });
    }
    // A release at the same instant as a reservation comes second.
    story.sort((a, b) => a.at.getTime() - b.at.getTime() || b.reserved - a.reserved);

    const changes = story.reduce((sum, event) => sum + event.onHand, 0);
    let running = { onHand: balance.onHand - changes, reserved: 0 };
    let lowest = running.onHand;
    for (const event of story) {
      running = {
        onHand: running.onHand + event.onHand,
        reserved: running.reserved + event.reserved,
      };
      lowest = Math.min(lowest, running.onHand - running.reserved);
    }
    // Where stock would have run short, more was there and a count wrote it off.
    const spare = Math.max(0, -lowest);
    if (spare) {
      const last = story.at(-1)?.at ?? middle;
      story.push({
        at: new Date(Math.min(last.getTime() + HOUR, plan.endedAt.getTime() - MINUTE)),
        type: 'adjusted',
        by: stockkeeper,
        reason: 'Damaged in storage',
        onHand: -spare,
        reserved: 0,
      });
      story.sort((a, b) => a.at.getTime() - b.at.getTime() || b.reserved - a.reserved);
    }
    story.unshift({
      at: plan.startedAt,
      type: 'opening',
      by: plan.imported ? null : stockkeeper,
      reason: plan.imported ? 'Imported stock level' : 'Opening count',
      onHand: balance.onHand - changes + spare,
      reserved: 0,
    });

    let stock: Stock = { onHand: 0, reserved: 0 };
    story.forEach((event, n) => {
      const next = changeStock(stock, event);
      if (!next) throw new Error(`Seed ledger breaks the stock rule at ${String(balance._id)}`);
      stock = next;
      ledger.movements.push({
        _id: oid(`movement:${String(balance._id)}:${n}`),
        ...base,
        variantId: balance.variantId,
        locationId: balance.locationId,
        type: event.type,
        onHandChange: event.onHand,
        reservedChange: event.reserved,
        onHandAfter: stock.onHand,
        reservedAfter: stock.reserved,
        orderId: event.orderId ?? null,
        reason: event.reason ?? null,
        actorId: event.by?._id ?? null,
        actorName: event.by?.name ?? 'System',
        at: event.at,
      });
    });
  });
  return ledger;
}
