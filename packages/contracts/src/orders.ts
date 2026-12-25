import { z } from 'zod';
import {
  FULFILLMENT_STATUSES,
  MAX_ORDER_LINES,
  MAX_QUANTITY,
  ORDER_ACTIONS,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
} from '@axis/commerce-domain';
import {
  count,
  currency,
  cursor,
  day,
  instant,
  minor,
  objectId,
  pageLimit,
  rangeChecks,
  search,
  slug,
  text,
  version,
} from './common';
import { orderReturn } from './returns';

export const ORDER_QUEUES = ['open', 'ready', 'late', 'unpaid', 'draft'] as const;
export const ORDER_STATUS_FILTERS = ['sales', ...ORDER_STATUSES] as const;
export const ordersQuery = rangeChecks(
  z.strictObject({
    store: slug,
    queue: z.enum(ORDER_QUEUES).optional(),
    /** Order number, customer name or exact SKU. */
    q: search,
    channel: objectId.optional(),
    /** `sales` means every order that counts towards sales. */
    status: z.enum(ORDER_STATUS_FILTERS).optional(),
    payment: z.enum(PAYMENT_STATUSES).optional(),
    fulfillment: z.enum(FULFILLMENT_STATUSES).optional(),
    from: day.optional(),
    to: day.optional(),
    limit: pageLimit,
    cursor,
  }),
);
export type OrdersQuery = z.infer<typeof ordersQuery>;

const state = {
  status: z.enum(ORDER_STATUSES),
  payment: z.enum(PAYMENT_STATUSES),
  fulfillment: z.enum(FULFILLMENT_STATUSES),
};
export const ordersSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      orderNo: z.string(),
      placedAt: instant,
      customer: z.string(),
      channel: z.string(),
      ...state,
      units: count,
      totalMinor: minor,
      currency,
    }),
  ),
  /** All matching orders, not only this page. */
  total: count,
  nextCursor: z.string().nullable(),
});
export type Orders = z.infer<typeof ordersSchema>;
export type OrderRow = Orders['items'][number];

/** How many orders wait in each queue, whatever other filters are set. */
export const orderQueuesSchema = z.object({
  all: count,
  open: count,
  ready: count,
  late: count,
  unpaid: count,
  draft: count,
  channels: z.array(z.object({ id: z.string(), name: z.string() })),
});
export type OrderQueues = z.infer<typeof orderQueuesSchema>;

export const orderDetailSchema = z.object({
  id: z.string(),
  orderNo: z.string(),
  version,
  store: z.object({ slug, name: z.string(), type: z.enum(['native', 'imported']) }),
  ...state,
  placedAt: instant,
  customer: z.object({ id: z.string(), name: z.string() }),
  channel: z.string(),
  externalId: z.string().nullable(),
  currency,
  items: z.array(
    z.object({
      variantId: z.string(),
      productId: z.string(),
      sku: z.string(),
      title: z.string(),
      quantity: count,
      fulfilled: count,
      cancelled: count,
      /** Units given back, once their return is completed. */
      returned: count,
      /** Units that were sent and are in no return yet. */
      returnable: count,
      /** Units still to send. */
      remaining: count,
      unitPriceMinor: minor,
      lineMinor: minor,
      discountMinor: minor,
      /** Where the units are held. Null for drafts and imported orders. */
      location: z.string().nullable(),
    }),
  ),
  discountPercent: count,
  merchandiseMinor: minor,
  discountMinor: minor,
  shippingMinor: minor,
  taxMinor: minor,
  totalMinor: minor,
  /** Simulated payment received. */
  paidMinor: minor,
  /** Simulated refunds of completed returns, with their tax. */
  refundedMinor: minor,
  returns: z.array(orderReturn),
  /** Whether you may start a return now. */
  canReturn: z.boolean(),
  shipments: z.array(
    z.object({
      id: z.string(),
      at: instant,
      trackingRef: z.string(),
      items: z.array(z.object({ title: z.string(), quantity: count })),
    }),
  ),
  notes: z.array(z.object({ id: z.string(), body: z.string(), author: z.string(), at: instant })),
  timeline: z.array(
    z.object({ id: z.string(), summary: z.string(), actor: z.string(), at: instant }),
  ),
  /** What you may do next, given the state, the source and your role. */
  actions: z.array(z.enum(ORDER_ACTIONS)),
});
export type OrderDetail = z.infer<typeof orderDetailSchema>;

const quantity = z.int('Use a whole number.').min(1, 'At least 1.').max(MAX_QUANTITY);
const lines = z
  .array(z.strictObject({ variantId: objectId, quantity }))
  .min(1, 'Add at least one product.')
  .max(MAX_ORDER_LINES)
  .refine((items) => new Set(items.map((item) => item.variantId)).size === items.length, {
    message: 'Each product can appear once. Change its quantity instead.',
  });
/** Prices and totals are never accepted from the client. */
export const quoteInput = z.strictObject({
  store: slug,
  items: lines,
  discountPercent: z.int().min(0).max(50, 'At most 50%.').default(0),
});
export type QuoteInput = z.input<typeof quoteInput>;
export const quoteSchema = z.object({
  currency,
  items: z.array(
    z.object({
      variantId: z.string(),
      sku: z.string(),
      title: z.string(),
      quantity: count,
      unitPriceMinor: minor,
      lineMinor: minor,
      /** The most one location can supply. A line is never split. */
      available: count,
    }),
  ),
  merchandiseMinor: minor,
  discountMinor: minor,
  shippingMinor: minor,
  taxMinor: minor,
  totalMinor: minor,
  canConfirm: z.boolean(),
});
export type Quote = z.infer<typeof quoteSchema>;

export const createOrderInput = quoteInput.extend({
  customerId: objectId,
  /** False saves a draft, which holds no stock. */
  confirm: z.boolean(),
});
export type CreateOrderInput = z.input<typeof createOrderInput>;
export const editOrderInput = quoteInput.omit({ store: true }).extend({
  customerId: objectId,
  version,
});
export type EditOrderInput = z.input<typeof editOrderInput>;

export const versionInput = z.strictObject({ version });
export const cancelOrderInput = z.strictObject({ version, reason: text(200) });
export const fulfillOrderInput = z.strictObject({ version, items: lines });
export const noteInput = z.strictObject({ body: text(1000) });

export const customerOptionsQuery = z.strictObject({ store: slug, q: search });
export const customerOptionsSchema = z.object({
  items: z.array(z.object({ id: z.string(), name: z.string() })),
});
export type CustomerOptions = z.infer<typeof customerOptionsSchema>;
