import { z } from 'zod';
import {
  comparison,
  count,
  currency,
  day,
  instant,
  minor,
  period,
  rangeChecks,
  slug,
} from './common';
import { PERMISSIONS, ROLES } from './permissions';

export * from './permissions';
export * from './catalog';
export * from './customers';
export * from './fulfillment';
export * from './inventory';
export * from './choices';
export * from './integrations';
export * from './orders';
export * from './returns';
export * from './sales';
export * from './settings';
export * from './shop';
export * from './tracking';
export { MAX_RANGE_DAYS, type Comparison } from './common';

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
  /** `private` is a visitor's own copy, `shared` is read-only. Null for real accounts. */
  demo: z.enum(['private', 'shared']).nullable(),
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
  /** The store this person wants to see first. */
  defaultStore: slug.nullable(),
  /** The clock used for "now". Demo data uses a fixed moment. */
  now: instant,
  stores: z.array(
    z.object({
      slug,
      name: z.string(),
      type: z.enum(['native', 'imported']),
      /** Whether the public shop is open. */
      shop: z.boolean(),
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
export const periodQuery = rangeChecks(z.strictObject({ store: slug, from: day, to: day }));
export type PeriodQuery = z.infer<typeof periodQuery>;

const totals = z.object({
  netSalesMinor: minor,
  orderCount: count,
  averageOrderMinor: minor.nullable(),
});

export const summarySchema = z.object({
  currency,
  current: totals.extend({ period }),
  previous: totals.extend({ period }),
  comparison,
  /** Relative change, null when there is no fair baseline. */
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
  comparison,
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
  channels: z.array(
    z.object({ id: z.string(), name: z.string(), netSalesMinor: minor, orderCount: count }),
  ),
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
