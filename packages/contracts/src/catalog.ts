import { z } from 'zod';
import { MAX_PRICE_MINOR } from '@axis/commerce-domain';
import {
  count,
  currency,
  instant,
  minor,
  objectId,
  paging,
  search,
  slug,
  text,
  version,
} from './common';

const status = z.enum(['active', 'archived']);

export const productsQuery = z.strictObject({
  store: slug,
  q: search,
  status: status.default('active'),
  category: z.string().trim().max(40).optional(),
  ...paging,
});
export type ProductsQuery = z.infer<typeof productsQuery>;
export const productsSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      category: z.string(),
      image: z.string().nullable(),
      status,
      variants: count,
      minPriceMinor: minor.nullable(),
      maxPriceMinor: minor.nullable(),
      currency,
      available: count,
    }),
  ),
  total: count,
  categories: z.array(z.string()),
});
export type Products = z.infer<typeof productsSchema>;

export const productDetailSchema = z.object({
  id: z.string(),
  version,
  title: z.string(),
  category: z.string(),
  description: z.string(),
  status,
  currency,
  store: z.object({ slug, name: z.string(), type: z.enum(['native', 'imported']) }),
  /** False for imported products and roles without write access. */
  editable: z.boolean(),
  variants: z.array(
    z.object({
      id: z.string(),
      version,
      sku: z.string(),
      label: z.string().nullable(),
      image: z.string().nullable(),
      priceMinor: minor,
      status,
      onHand: count,
      reserved: count,
      available: count,
    }),
  ),
  history: z.array(
    z.object({ id: z.string(), summary: z.string(), actor: z.string(), at: instant }),
  ),
});
export type ProductDetail = z.infer<typeof productDetailSchema>;

const priceMinor = z.int().min(1, 'The price must be above zero.').max(MAX_PRICE_MINOR);
const label = z.string().trim().max(40).nullable();
export const sku = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]+(?:-[A-Z0-9]+)*$/, 'Use letters, numbers and single hyphens.')
  .max(40);
export const variantInput = z.strictObject({ sku, label: label.default(null), priceMinor });
const productFields = {
  title: text(80),
  category: text(40),
  description: z.string().trim().max(2000).default(''),
};
export const createProductInput = z.strictObject({
  store: slug,
  ...productFields,
  variants: z
    .array(variantInput)
    .min(1)
    .max(30)
    .refine((all) => new Set(all.map((v) => v.sku)).size === all.length, {
      message: 'Each variant needs its own SKU.',
    }),
});
export type CreateProductInput = z.input<typeof createProductInput>;
export const updateProductInput = z.strictObject({ version, ...productFields });
export const productStatusInput = z.strictObject({ version, status });
/** The SKU is permanent, because orders and stock refer to it. */
export const updateVariantInput = z.strictObject({ version, label, priceMinor, status });

/** Variants to choose from when selling, receiving or moving stock. */
export const variantsQuery = z.strictObject({ store: slug, q: search });
export const variantsSchema = z.object({
  items: z.array(
    z.object({
      id: objectId,
      sku: z.string(),
      title: z.string(),
      category: z.string(),
      image: z.string().nullable(),
      priceMinor: minor,
      currency,
      available: count,
    }),
  ),
});
export type VariantOptions = z.infer<typeof variantsSchema>;
export type VariantOption = VariantOptions['items'][number];
