import { z } from 'zod';
import { FULFILLMENT_STATUSES, ORDER_STATUSES, PAYMENT_STATUSES } from '@axis/commerce-domain';
import { sku } from './catalog';
import { count, currency, instant, minor, slug } from './common';

export const SHOP_MAX_LINES = 20;
export const SHOP_MAX_QUANTITY = 10;

/** The public shop never receives internal IDs, exact stock or merchant fields. */
const store = z.object({ slug, name: z.string(), currency });
const image = z.object({ src: z.string(), alt: z.string() }).nullable();
const stock = z.enum(['in', 'low', 'out']);

export const catalogSchema = z.object({
  store,
  categories: z.array(z.string()),
  products: z.array(
    z.object({
      slug: z.string(),
      title: z.string(),
      category: z.string(),
      image,
      options: z.array(z.string()),
      minPriceMinor: minor,
      maxPriceMinor: minor,
      stock,
    }),
  ),
});
export type Catalog = z.infer<typeof catalogSchema>;
export type CatalogProduct = Catalog['products'][number];

export const shopProductSchema = z.object({
  store,
  slug: z.string(),
  title: z.string(),
  category: z.string(),
  description: z.string(),
  variants: z.array(
    z.object({
      sku: z.string(),
      label: z.string().nullable(),
      priceMinor: minor,
      image,
      stock,
      /** The most one order can take. */
      maxQuantity: count,
    }),
  ),
});
export type ShopProduct = z.infer<typeof shopProductSchema>;
export type ShopVariant = ShopProduct['variants'][number];

export const basket = z
  .array(z.strictObject({ sku, quantity: z.int().min(1).max(SHOP_MAX_QUANTITY) }))
  .min(1, 'The cart is empty.')
  .max(SHOP_MAX_LINES, `A cart holds up to ${SHOP_MAX_LINES} different products.`)
  .refine((lines) => new Set(lines.map((line) => line.sku)).size === lines.length, {
    message: 'Each product can appear once.',
  });

/** The cart in the address, such as `MUG-SAND:2,BWL-OAT:1`. It carries no prices. */
export const cartQuery = z.strictObject({
  items: z
    .string()
    .max(1500)
    .transform((value) =>
      value.split(',').map((part) => {
        const [name = '', quantity] = part.split(':');
        return { sku: name, quantity: Number(quantity) };
      }),
    )
    .pipe(basket),
});
export const cartSchema = z.object({
  store,
  lines: z.array(
    z.object({
      sku: z.string(),
      slug: z.string().nullable(),
      title: z.string(),
      image,
      quantity: count,
      unitPriceMinor: minor,
      lineMinor: minor,
      maxQuantity: count,
      /** `short` asks for more than there is. `gone` is no longer sold. */
      state: z.enum(['ok', 'short', 'gone']),
    }),
  ),
  merchandiseMinor: minor,
  shippingMinor: minor,
  taxMinor: minor,
  totalMinor: minor,
  /** False while any line needs attention. */
  ready: z.boolean(),
});
export type Cart = z.infer<typeof cartSchema>;
export type CartLine = Cart['lines'][number];

/** Random names from the browser. They say nothing about the person. */
export const occurrenceId = z.string().regex(/^[\w-]{16,64}$/);
export const consentAnswers = { analytics: z.boolean(), marketing: z.boolean() };
/** The visitor's choice together with a random name for this visit. */
export const visitInput = z.strictObject({
  visit: occurrenceId,
  version: z.int(),
  ...consentAnswers,
});
export type VisitInput = z.infer<typeof visitInput>;

/**
 * There is deliberately no field for a price, a name, an address or a card.
 * The total is only compared with the server's own, never used.
 */
export const checkoutInput = z.strictObject({
  items: basket,
  expectedTotalMinor: z.int().nonnegative(),
  payment: z.enum(['approve', 'decline']),
  /** Left out by visitors who said no. The order is the same either way. */
  tracking: visitInput.optional(),
});
export type CheckoutInput = z.input<typeof checkoutInput>;
export const checkoutSchema = z.object({
  receiptToken: z.string(),
  /** Names the purchase, so the browser's copy joins the server's. Null without consent. */
  purchaseEvent: z.string().nullable(),
});
export type Checkout = z.infer<typeof checkoutSchema>;

export const receiptSchema = z.object({
  store,
  orderNo: z.string(),
  placedAt: instant,
  timezone: z.string(),
  status: z.enum(ORDER_STATUSES),
  payment: z.enum(PAYMENT_STATUSES),
  fulfillment: z.enum(FULFILLMENT_STATUSES),
  items: z.array(
    z.object({
      sku: z.string(),
      title: z.string(),
      image,
      quantity: count,
      sent: count,
      unitPriceMinor: minor,
      lineMinor: minor,
    }),
  ),
  merchandiseMinor: minor,
  discountMinor: minor,
  shippingMinor: minor,
  taxMinor: minor,
  totalMinor: minor,
  refundedMinor: minor,
  shipments: z.array(z.object({ at: instant, trackingRef: z.string() })),
  /** Set only for a visitor who also belongs to the workspace. */
  manage: z.object({ workspace: slug, orderId: z.string() }).nullable(),
});
export type Receipt = z.infer<typeof receiptSchema>;
