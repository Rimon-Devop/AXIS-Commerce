import { z } from 'zod';
import {
  MAX_ORDER_LINES,
  MAX_QUANTITY,
  PAYMENT_STATUSES,
  RETURN_ACTIONS,
  RETURN_REASONS,
  RETURN_STATUSES,
} from '@axis/commerce-domain';
import { count, currency, instant, minor, objectId, paging, slug, text, version } from './common';

export const returnsQuery = z.strictObject({
  store: slug,
  /** Leave it out for every return. */
  status: z.enum(RETURN_STATUSES).optional(),
  ...paging,
});
export type ReturnsQuery = z.infer<typeof returnsQuery>;

const order = z.object({ id: z.string(), orderNo: z.string() });
const row = {
  id: z.string(),
  returnNo: z.string(),
  status: z.enum(RETURN_STATUSES),
  reason: z.enum(RETURN_REASONS),
  units: count,
  requestedAt: instant,
  currency,
  /** What was given back, or what would be if the return were completed now. Zero when rejected. */
  refundMinor: minor,
};
export const returnsSchema = z.object({
  items: z.array(z.object({ ...row, order, customer: z.string() })),
  total: count,
  /** Every return of the store, whatever tab is open. */
  counts: z.record(z.enum(RETURN_STATUSES), count),
});
export type Returns = z.infer<typeof returnsSchema>;
export type ReturnRow = Returns['items'][number];
/** The returns of one order, as its page lists them. */
export const orderReturn = z.object(row);

export const returnDetailSchema = z.object({
  ...row,
  version,
  store: slug,
  order: order.extend({ payment: z.enum(PAYMENT_STATUSES), shippingMinor: minor }),
  customer: z.object({ id: z.string(), name: z.string() }),
  note: z.string().nullable(),
  /** No payment service is connected, so there is no other way. */
  mode: z.literal('simulated'),
  items: z.array(
    z.object({
      variantId: z.string(),
      productId: z.string(),
      sku: z.string(),
      title: z.string(),
      quantity: count,
      /** Null until the goods have arrived. */
      restocked: count.nullable(),
      damaged: count.nullable(),
      amountMinor: minor,
    }),
  ),
  location: z.string().nullable(),
  goodsMinor: minor,
  taxMinor: minor,
  timeline: z.array(
    z.object({ id: z.string(), summary: z.string(), actor: z.string(), at: instant }),
  ),
  /** What you may do next, given the state and your role. */
  actions: z.array(z.enum(RETURN_ACTIONS)),
});
export type ReturnDetail = z.infer<typeof returnDetailSchema>;

const once = (items: { variantId: string }[]) =>
  new Set(items.map((item) => item.variantId)).size === items.length;
const twice = { message: 'Each product can appear once.' };

export const requestReturnInput = z.strictObject({
  /** The version of the order. */
  version,
  items: z
    .array(
      z.strictObject({
        variantId: objectId,
        quantity: z.int('Use a whole number.').min(1, 'At least 1.').max(MAX_QUANTITY),
      }),
    )
    .min(1, 'Choose at least one unit.')
    .max(MAX_ORDER_LINES)
    .refine(once, twice),
  reason: z.enum(RETURN_REASONS, 'Choose a reason.'),
  note: z.string().trim().max(500).optional(),
});
export type RequestReturnInput = z.input<typeof requestReturnInput>;
export const rejectReturnInput = z.strictObject({ version, reason: text(200) });
export const receiveReturnInput = z.strictObject({
  version,
  /** Where the good units go. Needed only when there are any. */
  locationId: objectId.optional(),
  /** Every product of the return. Units that are not restocked are written down as damaged. */
  items: z
    .array(
      z.strictObject({
        variantId: objectId,
        restocked: z.int('Use a whole number.').min(0, 'Not below 0.').max(MAX_QUANTITY),
      }),
    )
    .min(1)
    .max(MAX_ORDER_LINES)
    .refine(once, twice),
});
export type ReceiveReturnInput = z.input<typeof receiveReturnInput>;
export const completeReturnInput = z.strictObject({
  version,
  /** The amount the person saw. The server works it out again and refuses another one. */
  refundMinor: minor,
});
