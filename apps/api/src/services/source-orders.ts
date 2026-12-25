import mongoose, { type ClientSession, type Types } from 'mongoose';
import { compareSource, type Currency } from '@axis/commerce-domain';
import { audit } from '../db/command';
import type { IntegrationDoc, StoreDoc, VariantDoc } from '../db/models';
import type { WorkspaceScope } from '../db/scope';
import { JobError } from '../woocommerce/errors';
import {
  normalizeOrder,
  normalizeProduct,
  type SourceOrder,
  type SourceProduct,
} from '../woocommerce/normalize';
import { moveStock, openBalance } from './stock';

const { trusted } = mongoose;
export interface Shop {
  integration: IntegrationDoc;
  store: StoreDoc;
}
export type Outcome = 'created' | 'updated' | 'unchanged' | 'stale';

export async function requireShop(
  scope: WorkspaceScope,
  integrationId: unknown,
  tx?: ClientSession,
): Promise<Shop> {
  const integration = await scope.findOne('Integration', { _id: integrationId }, tx);
  const store = integration && (await scope.findOne('Store', { _id: integration.storeId }, tx));
  if (!store) throw new JobError('invalid', 'The integration no longer exists.');
  return { integration, store };
}

async function customerOf(
  scope: WorkspaceScope,
  tx: ClientSession,
  store: StoreDoc,
  order: SourceOrder,
) {
  const { name, email } = order.customer;
  const emailNormalized = email ?? `guest-${order.externalId}@${store.slug}.invalid`;
  const known = await scope.findOne('Customer', { storeId: store._id, emailNormalized }, tx);
  if (known) return { customerId: known._id, customerName: name };
  const [customerId] = await scope.insert(
    'Customer',
    [{ storeId: store._id, displayName: name, emailNormalized }],
    tx,
  );
  return { customerId, customerName: name };
}

const find = async (scope: WorkspaceScope, tx: ClientSession, shop: Shop, externalId: string) => {
  const channel = await scope.findOne(
    'Channel',
    { storeId: shop.store._id, type: 'simulated' },
    tx,
  );
  if (!channel) throw new JobError('invalid', 'The store has no channel for this shop.');
  const at = { storeId: shop.store._id, channelId: channel._id, externalId };
  return { at, order: await scope.findOne('Order', at, tx) };
};

/**
 * Saves what the other shop says about one order. News that is older than what
 * is stored changes nothing, in whatever order the messages arrive.
 */
export async function applyOrder(
  scope: WorkspaceScope,
  tx: ClientSession,
  shop: Shop,
  payload: unknown,
  /** A listed order exists right now, so it also brings back a deleted one. */
  listed: boolean,
): Promise<Outcome> {
  const { store, integration } = shop;
  const source = normalizeOrder(payload, store.currency as Currency);
  const { at, order } = await find(scope, tx, shop, source.externalId);
  if (order) {
    const deleted = order.sourceStatus === 'deleted';
    if (deleted && !listed) return 'stale';
    const news = compareSource(
      { modifiedAt: order.sourceUpdatedAt ?? null, hash: order.sourceHash ?? null },
      source,
    );
    if (news !== 'apply') return news;
  }
  const variants = await scope.find(
    'Variant',
    { storeId: store._id, sku: trusted({ $in: source.lines.map((line) => line.sku) }) },
    { tx },
  );
  const fulfilled = source.fulfillment === 'fulfilled';
  const items = source.lines.map((line) => {
    const variant = variants.find((item) => item.sku === line.sku);
    if (!variant) {
      // The next sync also reads the catalogue, so this can work later.
      throw new JobError('unavailable', 'The order has a product that AXIS does not know yet.');
    }
    return {
      variantId: variant._id,
      sku: line.sku,
      title: line.name,
      quantity: line.quantity,
      unitPriceMinor: line.unitPriceMinor,
      lineMinor: line.lineMinor,
      discountMinor: line.discountMinor,
      fulfilledQuantity: fulfilled ? line.quantity : 0,
      cancelledQuantity: 0,
    };
  });
  const fields = {
    status: source.status,
    paymentStatus: source.payment,
    fulfillmentStatus: source.fulfillment,
    items,
    units: items.reduce((sum, item) => sum + item.quantity, 0),
    merchandiseMinor: source.merchandiseMinor,
    discountMinor: source.discountMinor,
    shippingMinor: source.shippingMinor,
    taxMinor: source.taxMinor,
    totalMinor: source.totalMinor,
    orderedAt: source.createdAt,
    sourceStatus: source.sourceStatus,
    sourceUpdatedAt: source.modifiedAt,
    sourceHash: source.hash,
  };
  if (order) {
    await scope.update('Order', { _id: order._id }, { $set: fields, $inc: { version: 1 } }, tx);
    const from = order.sourceStatus;
    const change = from === source.sourceStatus ? '' : `: ${from} is now ${source.sourceStatus}`;
    await record(scope, tx, order._id, 'order.synced', `Updated by ${integration.name}${change}`);
    return 'updated';
  }
  const [id] = await scope.insert(
    'Order',
    [
      {
        ...at,
        ...(await customerOf(scope, tx, store, source)),
        orderNo: `${integration.orderPrefix}-${source.number}`,
        currency: store.currency,
        ...fields,
      },
    ],
    tx,
  );
  await record(scope, tx, id, 'order.imported', `Imported from ${integration.name}`);
  return 'created';
}

const record = (
  scope: WorkspaceScope,
  tx: ClientSession,
  resourceId: Types.ObjectId | undefined,
  action: string,
  summary: string,
) => audit(scope, tx, { action, resourceType: 'order', resourceId, summary });

/** An order deleted in the other shop is kept here as cancelled. */
export async function applyDeletion(
  scope: WorkspaceScope,
  tx: ClientSession,
  shop: Shop,
  payload: { id?: unknown },
): Promise<Outcome> {
  if (!Number.isSafeInteger(payload.id)) throw new JobError('invalid', 'The order has no number.');
  const { order } = await find(scope, tx, shop, String(payload.id));
  if (!order || order.sourceStatus === 'deleted') return 'unchanged';
  await scope.update(
    'Order',
    { _id: order._id },
    {
      $set: {
        status: 'cancelled',
        paymentStatus: 'voided',
        fulfillmentStatus: 'unfulfilled',
        items: order.items.map((item) => ({ ...item, fulfilledQuantity: 0 })),
        sourceStatus: 'deleted',
        sourceHash: null,
      },
      $inc: { version: 1 },
    },
    tx,
  );
  await record(scope, tx, order._id, 'order.synced', `Deleted in ${shop.integration.name}`);
  return 'updated';
}

const slugOf = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'product';

/** Adds a product the store does not have yet, or a further variant of one it has. */
async function addVariant(
  scope: WorkspaceScope,
  tx: ClientSession,
  { store, integration }: Shop,
  product: SourceProduct,
): Promise<VariantDoc> {
  const slug = slugOf(product.title);
  const same = await scope.findOne('Product', { storeId: store._id, slug }, tx);
  let productId = same?._id;
  if (!productId || !product.label) {
    [productId] = await scope.insert(
      'Product',
      [
        {
          storeId: store._id,
          slug: same ? `${slug}-${product.id}` : slug,
          title: product.title,
          category: product.category,
        },
      ],
      tx,
    );
    await audit(scope, tx, {
      action: 'product.created',
      resourceType: 'product',
      resourceId: productId,
      summary: `Imported from ${integration.name}`,
    });
  }
  const { sku, label, priceMinor } = product;
  const { currency } = store;
  const row = { storeId: store._id, productId, sku, label, currency, priceMinor };
  const [id] = await scope.insert('Variant', [row], tx);
  return (await scope.findOne('Variant', { _id: id }, tx)) as VariantDoc;
}

/** Brings prices and stock levels in line with the other shop. Returns how many changed. */
export async function applyProducts(
  scope: WorkspaceScope,
  tx: ClientSession,
  shop: Shop,
  payloads: unknown[],
): Promise<number> {
  const { store } = shop;
  const locations = await scope.find(
    'Location',
    { active: true },
    { sort: { priority: -1, _id: -1 }, limit: 1, tx },
  );
  let changes = 0;
  for (const payload of payloads) {
    const product = normalizeProduct(payload, store.currency as Currency);
    if (!product) continue;
    const { sku, priceMinor, stock } = product;
    const known = await scope.findOne('Variant', { storeId: store._id, sku }, tx);
    const variant = known ?? (await addVariant(scope, tx, shop, product));
    let changed = !known;
    if (variant.priceMinor !== priceMinor) {
      await scope.update(
        'Variant',
        { _id: variant._id },
        { $set: { priceMinor }, $inc: { version: 1 } },
        tx,
      );
      changed = true;
    }
    const [place] = await scope.find('InventoryBalance', { variantId: variant._id }, { tx });
    const locationId = place?.locationId ?? locations[0]?._id;
    if (stock !== null && locationId) {
      const at = { storeId: store._id, variantId: variant._id, locationId };
      const balance = place ?? (await openBalance(scope, tx, at));
      if (balance.onHand !== stock) {
        const change = { onHand: stock - balance.onHand, reserved: 0 };
        const reason = 'Imported stock level';
        await moveStock(scope, tx, { balance, type: 'adjusted', change, reason });
        changed = true;
      }
    }
    if (changed) changes += 1;
  }
  return changes;
}
