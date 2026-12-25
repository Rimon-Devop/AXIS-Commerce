import { applyBasisPoints, csvMoney, sumMinor, type Currency } from '@axis/commerce-domain';

/** Without a zone, the way WooCommerce writes dates. */
const wooDate = (date: Date) => date.toISOString().slice(0, 19);

export interface InventedOrder {
  number: number;
  status: string;
  currency: Currency;
  createdAt: Date;
  modifiedAt: Date;
  customer: { name: string; email: string };
  lines: {
    sku: string;
    title: string;
    quantity: number;
    lineMinor: number;
    discountMinor: number;
  }[];
  shippingMinor: number;
  taxBasisPoints: number;
}

/**
 * An order as the WooCommerce REST API v3 documents it. It also has fields
 * AXIS must drop, such as a phone number and an address, all invented.
 */
export function wooOrder(order: InventedOrder): Record<string, unknown> {
  const { currency } = order;
  const money = (minor: number) => csvMoney(minor, currency);
  const net = sumMinor(order.lines.map((line) => line.lineMinor - line.discountMinor));
  const tax = applyBasisPoints(net, order.taxBasisPoints);
  const [first = '', ...rest] = order.customer.name.split(' ');
  const address = {
    first_name: first,
    last_name: rest.join(' '),
    address_1: '1 Example Road',
    city: 'Exampletown',
    country: 'BD',
  };
  return {
    id: order.number,
    parent_id: 0,
    number: String(order.number),
    status: order.status,
    currency,
    date_created_gmt: wooDate(order.createdAt),
    date_modified_gmt: wooDate(order.modifiedAt),
    discount_total: money(sumMinor(order.lines.map((line) => line.discountMinor))),
    shipping_total: money(order.shippingMinor),
    total_tax: money(tax),
    total: money(net + order.shippingMinor + tax),
    customer_ip_address: '192.0.2.10',
    customer_note: 'Invented note',
    billing: { ...address, email: order.customer.email, phone: '000-0000' },
    shipping: address,
    line_items: order.lines.map((line, i) => ({
      id: order.number * 10 + i,
      name: line.title,
      sku: line.sku,
      quantity: line.quantity,
      subtotal: money(line.lineMinor),
      total: money(line.lineMinor - line.discountMinor),
    })),
  };
}

export interface InventedProduct {
  id: number;
  parentId: number;
  title: string;
  type: 'simple' | 'variable' | 'variation';
  option: string | null;
  category: string;
  sku: string;
  priceMinor: number;
  stock: number | null;
  currency: Currency;
}
export function wooProduct(product: InventedProduct): Record<string, unknown> {
  const { type } = product;
  return {
    id: product.id,
    parent_id: product.parentId,
    type,
    // Variations carry no name in the documented format.
    ...(type === 'variation' ? {} : { name: product.title }),
    status: 'publish',
    sku: product.sku,
    price: csvMoney(product.priceMinor, product.currency),
    manage_stock: product.stock !== null,
    stock_quantity: product.stock,
    ...(type === 'variation' ? {} : { categories: [{ id: 1, name: product.category }] }),
    attributes: product.option ? [{ id: 1, name: 'Colour', option: product.option }] : [],
  };
}
