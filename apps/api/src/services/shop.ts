import { createHash, createHmac } from 'node:crypto';
import mongoose, { type ClientSession } from 'mongoose';
import type { z } from 'zod';
import { priceOrder, type Currency } from '@axis/commerce-domain';
import {
  SHOP_MAX_QUANTITY,
  type Cart,
  type Catalog,
  type Checkout,
  type checkoutInput,
  type CheckoutInput,
  type Receipt as ReceiptView,
  type ShopProduct,
  type TrackInput,
} from '@axis/contracts';
import { runOnce } from '../db/command';
import {
  Membership,
  Receipt,
  StoreModel,
  WorkspaceModel,
  type ProductDoc,
  type StoreDoc,
  type VariantDoc,
  type WorkspaceDoc,
} from '../db/models';
import { systemScope, type WorkspaceScope } from '../db/scope';
import { HttpError, notFound } from '../http/errors';
import type { ActiveSession } from './auth';
import { insertOrder, insertPayment, mostAvailable, stockPlaces } from './order-commands';
import { announcePurchase, recordPurchase, trackVisit } from './tracking';

const { trusted } = mongoose;
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

const shopScope = (workspace: WorkspaceDoc, requestId: string) =>
  systemScope(workspace, 'Storefront', requestId);

interface Shop {
  scope: WorkspaceScope;
  store: StoreDoc;
  /** Orders only go to a workspace the visitor belongs to, never to the shared showcase. */
  canOrder: boolean;
}

/**
 * Finds the shop behind a public address. Visitors with a workspace of their
 * own see that one. Everybody else sees the original.
 */
export async function openShop(
  session: ActiveSession | null,
  slug: string,
  requestId: string,
): Promise<Shop> {
  const memberships = session
    ? await Membership.find({ userId: session.userId, state: 'active' }).lean()
    : [];
  const own = memberships.map((membership) => membership.workspaceId);
  const originals = await WorkspaceModel.find({ demoCopy: false }).select('_id').lean();
  for (const ids of [own, originals.map((workspace) => workspace._id)]) {
    const store = await StoreModel.findOne({
      slug,
      type: 'native',
      shopOpen: true,
      workspaceId: trusted({ $in: ids }),
    }).lean<StoreDoc>();
    const workspace =
      store && (await WorkspaceModel.findById(store.workspaceId).lean<WorkspaceDoc>());
    if (store && workspace) {
      const canOrder = ids === own && session?.demo !== 'shared';
      return { scope: shopScope(workspace, requestId), store, canOrder };
    }
  }
  throw notFound('This shop does not exist.');
}

const LOW = 5;
const describeStock = (available: number) =>
  available <= 0 ? 'out' : available <= LOW ? 'low' : 'in';
const describeStore = (store: StoreDoc) => ({
  slug: store.slug,
  name: store.name,
  currency: store.currency as Currency,
});
const describeImage = (product: ProductDoc, variant: VariantDoc | undefined) =>
  variant?.image
    ? {
        src: variant.image,
        alt: variant.label ? `${product.title}, ${variant.label}` : product.title,
      }
    : null;

/** Active variants of active products, with what one location can supply. */
async function shelf(shop: Shop, filter: { product?: object; variant?: object } = {}) {
  const { scope, store } = shop;
  const products = await scope.find('Product', {
    storeId: store._id,
    status: 'active',
    ...filter.product,
  });
  const variants = await scope.find(
    'Variant',
    {
      storeId: store._id,
      status: 'active',
      productId: trusted({ $in: products.map((product) => product._id) }),
      ...filter.variant,
    },
    { limit: 5000 },
  );
  const places = await stockPlaces(scope, variants);
  return products.flatMap((product) => {
    const own = variants.filter((variant) => variant.productId.equals(product._id));
    return own.length
      ? [
          {
            product,
            variants: own.map((variant) => ({
              variant,
              available: mostAvailable(places(variant)),
            })),
          },
        ]
      : [];
  });
}

export async function getCatalog(shop: Shop): Promise<Catalog> {
  const items = await shelf(shop);
  return {
    store: describeStore(shop.store),
    categories: [...new Set(items.map(({ product }) => product.category))].sort(),
    products: items
      .map(({ product, variants }) => {
        const prices = variants.map(({ variant }) => variant.priceMinor);
        const first = variants.find(({ available }) => available > 0) ?? variants[0];
        return {
          slug: product.slug,
          title: product.title,
          category: product.category,
          image: describeImage(product, first?.variant),
          options: variants.flatMap(({ variant }) => variant.label ?? []),
          minPriceMinor: Math.min(...prices),
          maxPriceMinor: Math.max(...prices),
          stock: describeStock(Math.max(...variants.map(({ available }) => available))),
        } as const;
      })
      .sort((a, b) => a.title.localeCompare(b.title)),
  };
}

export async function getShopProduct(shop: Shop, slug: string): Promise<ShopProduct> {
  const [found] = await shelf(shop, { product: { slug } });
  if (!found) throw notFound('This product is not sold here.');
  const { product, variants } = found;
  return {
    store: describeStore(shop.store),
    slug: product.slug,
    title: product.title,
    category: product.category,
    description: product.description,
    variants: variants.map(({ variant, available }) => ({
      sku: variant.sku,
      label: variant.label ?? null,
      priceMinor: variant.priceMinor,
      image: describeImage(product, variant),
      stock: describeStock(available),
      maxQuantity: Math.min(SHOP_MAX_QUANTITY, Math.max(0, available)),
    })),
  };
}

type Items = CheckoutInput['items'];

/** Prices a cart from the catalogue. Lines that cannot be bought are marked, not hidden. */
export async function getCart(shop: Shop, items: Items): Promise<Cart> {
  const { store } = shop;
  const rows = await shelf(shop, {
    variant: { sku: trusted({ $in: items.map((item) => item.sku) }) },
  });
  const lines = items.map(({ sku, quantity }): Cart['lines'][number] => {
    for (const { product, variants } of rows) {
      const match = variants.find(({ variant }) => variant.sku === sku);
      if (!match) continue;
      const { variant, available } = match;
      return {
        sku,
        slug: product.slug,
        title: variant.label ? `${product.title}, ${variant.label}` : product.title,
        image: describeImage(product, variant),
        quantity,
        unitPriceMinor: variant.priceMinor,
        lineMinor: variant.priceMinor * quantity,
        maxQuantity: Math.min(SHOP_MAX_QUANTITY, Math.max(0, available)),
        state: available >= quantity ? 'ok' : 'short',
      };
    }
    const none = { unitPriceMinor: 0, lineMinor: 0, maxQuantity: 0 };
    return { sku, slug: null, title: sku, image: null, quantity, ...none, state: 'gone' };
  });
  const sold = lines.filter((line) => line.state !== 'gone');
  const priced = priceOrder({
    lines: sold,
    discountPercent: 0,
    shippingMinor: sold.length ? store.shippingMinor : 0,
    taxBasisPoints: store.taxBasisPoints,
  });
  return {
    store: describeStore(store),
    lines,
    merchandiseMinor: priced.merchandiseMinor,
    shippingMinor: priced.shippingMinor,
    taxMinor: priced.taxMinor,
    totalMinor: priced.totalMinor,
    ready: lines.every((line) => line.state === 'ok'),
  };
}

/** One invented shopper per visitor, so a second order adds to the same history. */
async function shopper(shop: Shop, tx: ClientSession, session: ActiveSession) {
  const { scope, store } = shop;
  const code = sha256(`shopper:${session.userId}`).slice(0, 6);
  const emailNormalized = `shopper-${code}@${store.slug}.example.test`;
  const known = await scope.findOne('Customer', { storeId: store._id, emailNormalized }, tx);
  if (known) return { customerId: known._id, customerName: known.displayName };
  const customerName = `Shopper ${code.toUpperCase()}`;
  const [customerId] = await scope.insert(
    'Customer',
    [{ storeId: store._id, displayName: customerName, emailNormalized }],
    tx,
  );
  return { customerId: customerId as mongoose.Types.ObjectId, customerName };
}

function requireOwnCopy(shop: Shop, session: ActiveSession): void {
  if (shop.canOrder) return;
  throw new HttpError(
    403,
    'DEMO_COPY_NEEDED',
    session.demo
      ? 'All private demo copies are in use, so orders are paused. Try again in a few minutes.'
      : 'Your account does not belong to this shop. Sign out in AXIS to order as a demo visitor.',
  );
}

/**
 * Turns a cart into one paid AXIS order. Everything happens in one transaction:
 * a changed total, missing stock or a declined payment leaves nothing behind.
 */
export async function checkout(
  shop: Shop,
  session: ActiveSession,
  key: string,
  { tracking, ...input }: z.output<typeof checkoutInput>,
  secret: string,
): Promise<Checkout> {
  const { scope, store } = shop;
  requireOwnCopy(shop, session);
  const tokenFor = (orderId: string) =>
    createHmac('sha256', secret).update(`receipt:${orderId}`).digest('base64url');
  const command = `shop.checkout:${session.userId}`;
  // The privacy choice is not part of the order, so changing it cannot place a second one.
  const orderId = await runOnce(scope, key, command, input, async (tx) => {
    const skus = trusted({ $in: input.items.map((item) => item.sku) });
    const variants = await scope.find('Variant', { storeId: store._id, sku: skus }, { tx });
    const items = input.items.map(({ sku, quantity }) => {
      const variant = variants.find((v) => v.sku === sku);
      if (!variant) throw notFound('A product in your cart is no longer sold.');
      return { variantId: String(variant._id), quantity };
    });
    const order = await insertOrder(scope, tx, {
      store,
      channel: 'storefront',
      customer: await shopper(shop, tx, session),
      basket: { items, discountPercent: 0 },
      confirm: true,
      expectedTotalMinor: input.expectedTotalMinor,
    });
    if (input.payment === 'decline') {
      throw new HttpError(
        402,
        'PAYMENT_DECLINED',
        'The simulated payment was declined. Nothing was ordered or reserved.',
      );
    }
    await insertPayment(scope, tx, order);
    const tokenHash = sha256(tokenFor(String(order._id)));
    await scope.insert('Receipt', [{ orderId: order._id, tokenHash }], tx);
    await recordPurchase(scope, tx, store, order._id, tracking, secret);
    return order._id;
  });
  return {
    receiptToken: tokenFor(orderId),
    purchaseEvent: await announcePurchase(scope, store, orderId, secret),
  };
}

/** Events, like orders, only go to a workspace the visitor belongs to. */
export async function trackShop(shop: Shop, session: ActiveSession, input: TrackInput) {
  requireOwnCopy(shop, session);
  return trackVisit(shop.scope, shop.store, input);
}

/** The token is the only key to a receipt. Order numbers and IDs open nothing. */
export async function getReceipt(
  session: ActiveSession | null,
  token: string,
  requestId: string,
): Promise<ReceiptView> {
  const missing = () =>
    notFound('This receipt is not available. Demo orders are deleted with their demo copy.');
  if (!/^[\w-]{43}$/.test(token)) throw missing();
  const receipt = await Receipt.findOne({ tokenHash: sha256(token) }).lean();
  const workspace =
    receipt && (await WorkspaceModel.findById(receipt.workspaceId).lean<WorkspaceDoc>());
  if (!workspace || (workspace.expiresAt && workspace.expiresAt <= new Date())) throw missing();
  const scope = shopScope(workspace, requestId);
  const orderId = receipt.orderId;
  const order = await scope.findOne('Order', { _id: orderId });
  const store = order && (await scope.findOne('Store', { _id: order.storeId }));
  if (!order || !store) throw missing();
  const [variants, shipments, member] = await Promise.all([
    scope.find('Variant', { _id: trusted({ $in: order.items.map((item) => item.variantId) }) }),
    scope.find('Fulfillment', { orderId }, { sort: { at: 1, _id: 1 } }),
    session &&
      Membership.exists({
        userId: session.userId,
        workspaceId: workspace._id,
        state: 'active',
      }),
  ]);
  return {
    store: describeStore(store),
    orderNo: order.orderNo,
    placedAt: order.orderedAt.toISOString(),
    timezone: store.timezone,
    status: order.status,
    payment: order.paymentStatus,
    fulfillment: order.fulfillmentStatus,
    items: order.items.map((item) => {
      const src = variants.find((v) => v._id.equals(item.variantId))?.image;
      return {
        sku: item.sku,
        title: item.title,
        image: src ? { src, alt: item.title } : null,
        quantity: item.quantity,
        sent: item.fulfilledQuantity,
        unitPriceMinor: item.unitPriceMinor,
        lineMinor: item.lineMinor,
      };
    }),
    merchandiseMinor: order.merchandiseMinor,
    discountMinor: order.discountMinor,
    shippingMinor: order.shippingMinor,
    taxMinor: order.taxMinor,
    totalMinor: order.totalMinor,
    refundedMinor: order.refundedMinor ?? 0,
    shipments: shipments.map(({ at, trackingRef }) => ({ at: at.toISOString(), trackingRef })),
    manage: member ? { workspace: workspace.slug, orderId: String(orderId) } : null,
  };
}
