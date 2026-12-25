import { z } from 'zod';
import { count, currency, instant, minor, paging, search, slug, text, version } from './common';
import { ordersSchema } from './orders';

/** By number of sales: orders that were placed and not cancelled. */
export const CUSTOMER_SEGMENTS = ['first', 'returning', 'none'] as const;
export const CUSTOMER_SORTS = ['recent', 'value', 'name'] as const;
export const MAX_TAGS = 8;

const tag = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[\p{L}\p{N}]+(?:[ -][\p{L}\p{N}]+)*$/u, 'Use letters, numbers, spaces and hyphens.')
  .max(24, 'Use 24 characters or fewer.');

export const customersQuery = z.strictObject({
  store: slug,
  /** Name, email or order number. */
  q: search,
  segment: z.enum(CUSTOMER_SEGMENTS).optional(),
  tag: tag.optional(),
  sort: z.enum(CUSTOMER_SORTS).default('recent'),
  ...paging,
});
export type CustomersQuery = z.infer<typeof customersQuery>;

export const customersSchema = z.object({
  currency,
  items: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      tags: z.array(z.string()),
      orderCount: count,
      netSalesMinor: minor,
      lastOrderAt: instant.nullable(),
    }),
  ),
  total: count,
  /** Every tag used in this store. */
  tags: z.array(z.string()),
});
export type Customers = z.infer<typeof customersSchema>;
export type CustomerRow = Customers['items'][number];

export const customerDetailSchema = z.object({
  id: z.string(),
  version,
  name: z.string(),
  /** Null when the role may not see contact details. */
  email: z.string().nullable(),
  store: z.object({ slug, name: z.string() }),
  tags: z.array(z.string()),
  currency,
  sales: z.object({
    orderCount: count,
    netSalesMinor: minor,
    averageOrderMinor: minor.nullable(),
    units: count,
    firstOrderAt: instant.nullable(),
    lastOrderAt: instant.nullable(),
  }),
  /** Newest first, including drafts and cancelled orders. */
  orders: ordersSchema.shape.items,
  /** Can be more than are listed. */
  orderTotal: count,
  notes: z.array(z.object({ id: z.string(), body: z.string(), author: z.string(), at: instant })),
  timeline: z.array(
    z.object({ id: z.string(), summary: z.string(), actor: z.string(), at: instant }),
  ),
});
export type CustomerDetail = z.infer<typeof customerDetailSchema>;

export const customerTagsInput = z.strictObject({
  version,
  tags: z
    .array(tag)
    .max(MAX_TAGS, `Use up to ${MAX_TAGS} tags.`)
    .transform((tags) => [...new Set(tags)].sort()),
});
export const customerNoteInput = z.strictObject({ body: text(1000) });
