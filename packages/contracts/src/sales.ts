import { z } from 'zod';
import {
  comparison,
  count,
  currency,
  day,
  minor,
  objectId,
  paging,
  period,
  rangeChecks,
  slug,
} from './common';

const selection = { store: slug, from: day, to: day, channel: objectId.optional() };

const goods = {
  orderCount: count,
  units: count,
  grossMinor: minor,
  discountMinor: minor,
  /** Completed returns after discount, on the day of the original order. */
  returnedMinor: minor,
  /** Gross minus discounts and returns, without shipping or tax. */
  netMinor: minor,
  averageOrderMinor: minor.nullable(),
};
const ratio = z.number().nullable();

export const salesQuery = rangeChecks(z.strictObject(selection));
export type SalesQuery = z.infer<typeof salesQuery>;

export const salesSummarySchema = z.object({
  currency,
  period,
  previousPeriod: period,
  comparison,
  current: z.object({
    ...goods,
    shippingMinor: minor,
    taxMinor: minor,
    totalMinor: minor,
    /** Part of the total that no payment has been recorded for. */
    unpaidMinor: minor,
    unpaidCount: count,
  }),
  previous: z.object(goods),
  change: z.object({
    gross: ratio,
    discount: ratio,
    returned: ratio,
    net: ratio,
    orderCount: ratio,
    units: ratio,
    averageOrder: ratio,
  }),
  /** Orders placed in these dates that do not count. */
  leftOut: z.object({ cancelled: count, drafts: count }),
});
export type SalesSummary = z.infer<typeof salesSummarySchema>;

export const salesTrendQuery = rangeChecks(
  z.strictObject({
    ...selection,
    /** Weeks are counted from the first day, so both periods split the same way. */
    group: z.enum(['day', 'week']).default('day'),
  }),
);
export type SalesTrendQuery = z.infer<typeof salesTrendQuery>;
const point = z.object({ ...period.shape, ...goods });
export const salesTrendSchema = z.object({
  currency,
  comparison,
  current: z.array(point),
  previous: z.array(point),
});
export type SalesTrend = z.infer<typeof salesTrendSchema>;
export type SalesPoint = SalesTrend['current'][number];

const performance = {
  ...goods,
  /** Part of net sales, null when there are none. */
  share: ratio,
  previousNetMinor: minor.nullable(),
  change: ratio,
};
export const salesChannelsSchema = z.object({
  currency,
  comparison,
  /** Every channel of the store, also those without sales. */
  channels: z.array(z.object({ id: z.string(), name: z.string(), ...performance })),
});
export type SalesChannels = z.infer<typeof salesChannelsSchema>;

export const PRODUCT_SORTS = ['net', 'units', 'orders', 'name'] as const;
export const salesProductsQuery = rangeChecks(
  z.strictObject({ ...selection, sort: z.enum(PRODUCT_SORTS).default('net'), ...paging }),
);
export type SalesProductsQuery = z.infer<typeof salesProductsQuery>;
export const salesProductsSchema = z.object({
  currency,
  comparison,
  /** Variants sold, not only this page. */
  total: count,
  items: z.array(
    z.object({
      variantId: z.string(),
      productId: z.string(),
      sku: z.string(),
      title: z.string(),
      category: z.string(),
      image: z.string().nullable(),
      ...performance,
    }),
  ),
});
export type SalesProducts = z.infer<typeof salesProductsSchema>;
export type SalesProduct = SalesProducts['items'][number];

// Reports
export const REPORT_TYPES = ['days', 'channels', 'products', 'orders', 'stores'] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

const reportFields = {
  type: z.enum(REPORT_TYPES),
  /** Every report except `stores` covers one store. */
  store: slug.optional(),
  from: day,
  to: day,
  channel: objectId.optional(),
  /** Narrows `stores` to one currency. Currencies are never added together. */
  currency: currency.optional(),
};
type ReportFields = z.infer<z.ZodObject<typeof reportFields>>;
const oneSubject = <T extends z.ZodType<ReportFields>>(schema: T) =>
  schema
    .refine((q) => (q.type === 'stores' ? !q.store && !q.channel : !!q.store), {
      path: ['store'],
      message: 'Choose a store. Only the stores report covers all of them.',
    })
    .refine((q) => q.type === 'stores' || !q.currency, {
      path: ['currency'],
      message: 'Only the stores report can be narrowed to a currency.',
    });

export const reportQuery = oneSubject(rangeChecks(z.strictObject({ ...reportFields, ...paging })));
export type ReportQuery = z.infer<typeof reportQuery>;
/** The same filters without paging. A file always has every row. */
export const exportInput = oneSubject(rangeChecks(z.strictObject(reportFields)));
export type ExportInput = z.infer<typeof exportInput>;

export const REPORT_KINDS = ['text', 'count', 'money', 'percent'] as const;
const cells = z.array(z.union([z.string(), z.number(), z.null()]));
/** One shape for every report. The file has the same columns, rows and order. */
export const reportSchema = z.object({
  columns: z.array(z.object({ label: z.string(), kind: z.enum(REPORT_KINDS) })),
  rows: z.array(
    z.object({
      /** The day, or the ID of the channel, product, order or store. */
      ref: z.string(),
      currency,
      cells,
    }),
  ),
  /** Over all rows. Null where adding up would be wrong. */
  totals: z.object({ currency, cells }).nullable(),
  total: count,
  comparison: comparison.nullable(),
  previousPeriod: period,
});
export type Report = z.infer<typeof reportSchema>;
export type ReportRow = Report['rows'][number];

export const exportsSchema = z.object({
  items: z.array(
    z.object({ id: z.string(), summary: z.string(), by: z.string(), at: z.iso.datetime() }),
  ),
});
export type Exports = z.infer<typeof exportsSchema>;
