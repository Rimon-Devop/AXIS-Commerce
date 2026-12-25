import { z } from 'zod';
import { countDays, CURRENCIES, isDayKey, type Currency } from '@axis/commerce-domain';

export const MAX_RANGE_DAYS = 366;

export const slug = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(60);
export const day = z.string().refine(isDayKey, {
  message: 'Use a real date in YYYY-MM-DD format.',
  // Range checks below need valid days.
  abort: true,
});
export const instant = z.iso.datetime();
export const minor = z.int();
export const count = z.int().nonnegative();
export const currency = z.enum(Object.keys(CURRENCIES) as [Currency, ...Currency[]]);

export const period = z.object({ from: day, to: day });
/** Records must cover the whole earlier period before anything is compared with it. */
export const comparison = z.object({
  coverage: z.enum(['complete', 'incomplete', 'none']),
  /** The day of the store's first order. */
  recordsFrom: day.nullable(),
});
export type Comparison = z.infer<typeof comparison>;

export const objectId = z.string().regex(/^[0-9a-f]{24}$/, 'This ID is not valid.');
export const version = z.int().nonnegative();
/** Free text from a person. Always shown as text, never as HTML. */
export const text = (max: number) => z.string().trim().min(1, 'Fill this in.').max(max);
export const search = z.string().trim().max(60).optional();
export const pageLimit = z.coerce.number().int().min(1).max(100).default(25);
export const cursor = z.string().max(200).optional();
export const paging = {
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: pageLimit,
};

export function rangeChecks<
  T extends z.ZodType<{ from?: string | undefined; to?: string | undefined }>,
>(schema: T) {
  const days = (q: { from?: string | undefined; to?: string | undefined }) =>
    q.from && q.to ? countDays(q.from, q.to) : 1;
  return schema
    .refine((q) => days(q) >= 1, {
      path: ['to'],
      message: 'The end date must not be before the start date.',
    })
    .refine((q) => days(q) <= MAX_RANGE_DAYS, {
      path: ['to'],
      message: `Choose ${MAX_RANGE_DAYS} days or fewer.`,
    });
}
