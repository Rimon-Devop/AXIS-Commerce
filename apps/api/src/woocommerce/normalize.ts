import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  CURRENCIES,
  divideRound,
  MAX_QUANTITY,
  parseMinor,
  sumMinor,
  type Currency,
} from '@axis/commerce-domain';
import { invalid, JobError } from './errors';

/** Dates come without a zone. The `_gmt` fields are UTC. */
const gmt = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/)
  .transform((value) => new Date(`${value}Z`))
  .refine((date) => !Number.isNaN(date.getTime()));
const amount = z.string().max(20);
const short = z.string().trim().max(200);

const orderPayload = z.object({
  id: z.int().positive(),
  number: z.string().trim().min(1).max(40),
  status: z.string().max(40),
  currency: z.string().max(3),
  date_created_gmt: gmt,
  date_modified_gmt: gmt,
  discount_total: amount,
  shipping_total: amount,
  total_tax: amount,
  total: amount,
  billing: z.object({ first_name: short, last_name: short, email: short }),
  line_items: z
    .array(
      z.object({
        name: short,
        sku: short.nullable(),
        quantity: z.int().positive().max(MAX_QUANTITY),
        subtotal: amount,
        total: amount,
      }),
    )
    .min(1)
    .max(100),
});

/** Everything AXIS reads from an order. The rest is dropped before anything is saved. */
const ORDER_FIELDS = Object.keys(orderPayload.shape).filter(
  (name) => name !== 'billing' && name !== 'line_items',
);
const pick = (from: unknown, names: readonly string[]) => {
  const source = (from ?? {}) as Record<string, unknown>;
  // Text and numbers only, and never more text than a field can need.
  return Object.fromEntries(
    names
      .map((name) => [name, source[name]] as const)
      .filter(([, value]) => ['string', 'number'].includes(typeof value))
      .map(([name, value]) => [name, typeof value === 'string' ? value.slice(0, 300) : value]),
  );
};
export type Reduced = Record<string, unknown>;

/** Keeps the fields AXIS uses. Phone, addresses, notes and network data never get stored. */
export function reduceOrder(payload: unknown): Reduced {
  const order = (payload ?? {}) as { billing?: unknown; line_items?: unknown };
  const lines = Array.isArray(order.line_items) ? order.line_items.slice(0, 101) : [];
  return {
    ...pick(order, ORDER_FIELDS),
    billing: pick(order.billing, ['first_name', 'last_name', 'email']),
    line_items: lines.map((line) => pick(line, ['name', 'sku', 'quantity', 'subtotal', 'total'])),
  };
}
/** The same without the person, for showing and for keeping. */
export const withoutPerson = (payload: Reduced): Reduced => ({
  ...payload,
  ...('billing' in payload ? { billing: 'removed' } : {}),
});

type State = Pick<SourceOrder, 'status' | 'payment' | 'fulfillment'>;
const cancelled: State = { status: 'cancelled', payment: 'voided', fulfillment: 'unfulfilled' };
const waiting: State = { status: 'confirmed', payment: 'unpaid', fulfillment: 'unfulfilled' };
/** WooCommerce statuses in AXIS terms. An unknown one is refused, never guessed. */
const STATUS: Record<string, State> = {
  pending: waiting,
  'on-hold': waiting,
  processing: { ...waiting, payment: 'simulatedPaid' },
  completed: { status: 'completed', payment: 'simulatedPaid', fulfillment: 'fulfilled' },
  cancelled,
  refunded: cancelled,
  failed: cancelled,
  trash: cancelled,
};

export interface SourceOrder {
  externalId: string;
  number: string;
  sourceStatus: string;
  status: 'confirmed' | 'completed' | 'cancelled';
  payment: 'unpaid' | 'simulatedPaid' | 'voided';
  fulfillment: 'unfulfilled' | 'fulfilled';
  createdAt: Date;
  modifiedAt: Date;
  customer: { name: string; email: string | null };
  lines: {
    sku: string;
    name: string;
    quantity: number;
    unitPriceMinor: number;
    lineMinor: number;
    discountMinor: number;
  }[];
  merchandiseMinor: number;
  discountMinor: number;
  shippingMinor: number;
  taxMinor: number;
  totalMinor: number;
  /** Tells whether anything AXIS keeps has changed. */
  hash: string;
}

/** Turns an order of the other shop into AXIS terms, or says why it cannot be used. */
export function normalizeOrder(payload: unknown, currency: Currency): SourceOrder {
  const parsed = orderPayload.safeParse(payload);
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0] ?? '')))];
    throw invalid(`The order is not in the expected format (${fields.join(', ') || 'content'}).`);
  }
  const order = parsed.data;
  const state = STATUS[order.status];
  // Own statuses added by plugins. The value itself is not repeated, it could be anything.
  if (!state) throw new JobError('unsupported', 'The order has a status AXIS does not know.');
  if (order.currency !== currency) {
    const known = order.currency in CURRENCIES ? order.currency : 'another currency';
    throw new JobError(
      'unsupported',
      `The order is in ${known}, but this store keeps its books in ${currency}.`,
    );
  }
  const money = (value: string) => {
    const result = parseMinor(value, currency);
    if (result === null) throw invalid('An amount in the order cannot be read.');
    return result;
  };
  const lines = order.line_items.map((line) => {
    const lineMinor = money(line.subtotal);
    const discountMinor = lineMinor - money(line.total);
    if (!line.sku) throw new JobError('unsupported', `"${line.name}" has no SKU to match it by.`);
    if (discountMinor < 0) throw invalid('A line costs more after its discount.');
    return {
      sku: line.sku,
      name: line.name,
      quantity: line.quantity,
      unitPriceMinor: divideRound(lineMinor, line.quantity),
      lineMinor,
      discountMinor,
    };
  });
  const merchandiseMinor = sumMinor(lines.map((line) => line.lineMinor));
  const discountMinor = sumMinor(lines.map((line) => line.discountMinor));
  const shippingMinor = money(order.shipping_total);
  const taxMinor = money(order.total_tax);
  const totalMinor = money(order.total);
  if (merchandiseMinor - discountMinor + shippingMinor + taxMinor !== totalMinor) {
    throw new JobError(
      'unsupported',
      'The amounts do not add up to the total. Orders with extra fees cannot be recorded.',
    );
  }
  const email = order.billing.email.toLowerCase();
  if (email && !z.email().safeParse(email).success) {
    throw invalid('The email address in the order is not valid.');
  }
  const name = `${order.billing.first_name} ${order.billing.last_name}`.trim();
  const kept = {
    externalId: String(order.id),
    number: order.number,
    sourceStatus: order.status,
    ...state,
    createdAt: order.date_created_gmt,
    customer: { name: name || 'Guest', email: email || null },
    lines,
    merchandiseMinor,
    discountMinor,
    shippingMinor,
    taxMinor,
    totalMinor,
  };
  return {
    ...kept,
    modifiedAt: order.date_modified_gmt,
    hash: createHash('sha256').update(JSON.stringify(kept)).digest('hex'),
  };
}

const productPayload = z.object({
  id: z.int().positive(),
  name: short.min(1),
  type: z.string().max(40),
  status: z.string().max(40),
  sku: short,
  price: amount,
  /** `parent` means that the variations share one count, which cannot be split. */
  manage_stock: z.union([z.boolean(), z.literal('parent')]),
  stock_quantity: z.int().nullable(),
  attributes: z.array(z.object({ option: short.optional() })).default([]),
  categories: z.array(z.object({ name: short })).default([]),
});
export interface SourceProduct {
  id: number;
  sku: string;
  title: string;
  /** Null for a product with a single variant. */
  label: string | null;
  category: string;
  priceMinor: number;
  /** Null when the shop does not count it. */
  stock: number | null;
}

/** Null for products AXIS leaves alone: unpublished, without a SKU, or not a single item. */
export function normalizeProduct(payload: unknown, currency: Currency): SourceProduct | null {
  const parsed = productPayload.safeParse(payload);
  if (!parsed.success) throw invalid('A product is not in the expected format.');
  const { id, name, type, status, sku, price, categories, attributes } = parsed.data;
  const { manage_stock: counted, stock_quantity: quantity } = parsed.data;
  if (status !== 'publish' || !sku || !['simple', 'variation'].includes(type)) return null;
  const priceMinor = parseMinor(price, currency);
  if (priceMinor === null) throw invalid('The price of a product cannot be read.');
  return {
    id,
    sku,
    title: name,
    label:
      type === 'variation'
        ? attributes
            .map((attribute) => attribute.option)
            .filter(Boolean)
            .join(', ') || sku
        : null,
    category: categories[0]?.name || 'Uncategorised',
    priceMinor,
    // Shops that sell on backorder count below zero. AXIS stock cannot.
    stock: counted !== true || quantity === null ? null : Math.max(0, quantity),
  };
}
