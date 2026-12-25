import { z } from 'zod';
import {
  countDays,
  CURRENCIES,
  FULFILLMENT_STATUSES,
  isDayKey,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  type Currency,
} from '@axis/commerce-domain';
import { PERMISSIONS, ROLES } from './permissions';

export * from './permissions';

export const MAX_RANGE_DAYS = 366;

const slug = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(60);
const day = z.string().refine(isDayKey, {
  message: 'Use a real date in YYYY-MM-DD format.',
  // Range checks below need valid days.
  abort: true,
});
const instant = z.iso.datetime();
const minor = z.int();
const count = z.int().nonnegative();
const currency = z.enum(Object.keys(CURRENCIES) as [Currency, ...Currency[]]);

export const errorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string(),
    fieldErrors: z.array(z.object({ path: z.string(), message: z.string() })),
  }),
});
export type ApiErrorBody = z.infer<typeof errorSchema>;

// Authentication
export const loginSchema = z.strictObject({
  email: z.email('Enter a valid email address.').max(254),
  password: z.string().min(1, 'Enter your password.').max(200),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const sessionSchema = z.object({
  user: z.object({ displayName: z.string(), email: z.string().nullable() }),
  demo: z.boolean(),
  expiresAt: instant,
  csrfToken: z.string(),
  workspaces: z.array(z.object({ slug, name: z.string(), role: z.enum(ROLES) })),
});
export type Session = z.infer<typeof sessionSchema>;

// Workspace
export const workspaceParams = z.strictObject({ workspaceSlug: slug });
export const workspaceSchema = z.object({
  slug,
  name: z.string(),
  demo: z.boolean(),
  role: z.enum(ROLES),
  permissions: z.array(z.enum(PERMISSIONS)),
  /** The clock used for "now". Demo data uses a fixed moment. */
  now: instant,
  stores: z.array(
    z.object({
      slug,
      name: z.string(),
      type: z.enum(['native', 'imported']),
      currency,
      timezone: z.string(),
      today: day,
    }),
  ),
});
export type Workspace = z.infer<typeof workspaceSchema>;
export type Store = Workspace['stores'][number];

// Dashboard
export const storeQuery = z.strictObject({ store: slug });
export const periodQuery = z
  .strictObject({ store: slug, from: day, to: day })
  .refine((q) => countDays(q.from, q.to) >= 1, {
    path: ['to'],
    message: 'The end date must not be before the start date.',
  })
  .refine((q) => countDays(q.from, q.to) <= MAX_RANGE_DAYS, {
    path: ['to'],
    message: `Choose ${MAX_RANGE_DAYS} days or fewer.`,
  });
export type PeriodQuery = z.infer<typeof periodQuery>;

const period = z.object({ from: day, to: day });
const totals = z.object({
  netSalesMinor: minor,
  orderCount: count,
  averageOrderMinor: minor.nullable(),
});

export const summarySchema = z.object({
  currency,
  current: totals.extend({ period }),
  previous: totals.extend({ period }),
  /** Relative change, null when there is no baseline. */
  change: z.object({
    netSales: z.number().nullable(),
    orderCount: z.number().nullable(),
    averageOrder: z.number().nullable(),
  }),
  /** A snapshot at the workspace clock. It ignores the selected dates. */
  openFulfillment: z.object({ count, lateCount: count, asOf: instant }),
});
export type Summary = z.infer<typeof summarySchema>;

const point = z.object({ day, netSalesMinor: minor, orderCount: count });
export const seriesSchema = z.object({
  currency,
  current: z.array(point),
  previous: z.array(point),
});
export type Series = z.infer<typeof seriesSchema>;

export const ATTENTION_KINDS = [
  'stock_out',
  'stock_low',
  'orders_late',
  'payment_pending',
  'sync_stale',
] as const;
export const attentionSchema = z.object({
  items: z.array(
    z.object({
      kind: z.enum(ATTENTION_KINDS),
      severity: z.enum(['critical', 'warning', 'info']),
      count: z.int().positive(),
      openedAt: instant,
      openedDay: day,
      subject: z.string().nullable(),
    }),
  ),
});
export type Attention = z.infer<typeof attentionSchema>;
export type AttentionItem = Attention['items'][number];

export const channelsSchema = z.object({
  currency,
  channels: z.array(z.object({ name: z.string(), netSalesMinor: minor, orderCount: count })),
});
export type Channels = z.infer<typeof channelsSchema>;

export const lowStockQuery = z.strictObject({
  store: slug,
  limit: z.coerce.number().int().min(1).max(50).default(5),
});
export const lowStockSchema = z.object({
  total: count,
  items: z.array(
    z.object({
      sku: z.string(),
      product: z.string(),
      variant: z.string().nullable(),
      location: z.string(),
      onHand: count,
      reserved: count,
      available: count,
      reorderPoint: count,
      state: z.enum(['out', 'low']),
    }),
  ),
});
export type LowStock = z.infer<typeof lowStockSchema>;

// Orders
export const ORDER_QUEUES = ['open', 'late', 'unpaid'] as const;
export const ordersQuery = z.strictObject({
  store: slug,
  queue: z.enum(ORDER_QUEUES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().max(200).optional(),
});
export type OrdersQuery = z.infer<typeof ordersQuery>;
export const ordersSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      orderNo: z.string(),
      placedAt: instant,
      customer: z.string(),
      channel: z.string(),
      status: z.enum(ORDER_STATUSES),
      payment: z.enum(PAYMENT_STATUSES),
      fulfillment: z.enum(FULFILLMENT_STATUSES),
      units: count,
      totalMinor: minor,
      currency,
    }),
  ),
  nextCursor: z.string().nullable(),
});
export type Orders = z.infer<typeof ordersSchema>;
export type OrderRow = Orders['items'][number];
