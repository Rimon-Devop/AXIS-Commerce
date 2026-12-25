import { z } from 'zod';
import { count, instant, objectId, slug, version } from './common';

/** Paid orders with units still to send, oldest first. */
export const fulfillmentQuery = z.strictObject({ store: slug, location: objectId.optional() });
export type FulfillmentQuery = z.infer<typeof fulfillmentQuery>;

export const fulfillmentSchema = z.object({
  orders: z.array(
    z.object({
      id: z.string(),
      orderNo: z.string(),
      version,
      placedAt: instant,
      late: z.boolean(),
      customer: z.string(),
      /** Units in this order that wait at another location than the one chosen. */
      elsewhere: count,
      lines: z.array(
        z.object({
          variantId: z.string(),
          sku: z.string(),
          title: z.string(),
          image: z.string().nullable(),
          quantity: count,
          location: z.string(),
        }),
      ),
    }),
  ),
  /** Can be more than are listed. */
  total: count,
  /** Open orders that cannot be sent until they are paid. */
  unpaid: count,
  locations: z.array(z.object({ id: z.string(), name: z.string(), units: count })),
});
export type FulfillmentQueue = z.infer<typeof fulfillmentSchema>;
export type FulfillmentOrder = FulfillmentQueue['orders'][number];
