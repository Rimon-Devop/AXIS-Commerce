import mongoose, { type ClientSession, type Types } from 'mongoose';
import { formatMinor, type Currency } from '@axis/commerce-domain';
import type { ProductDetail, Products, ProductsQuery, VariantOptions } from '@axis/contracts';
import { audit, runOnce, stale, uniqueField } from '../db/command';
import type { BalanceDoc, ProductDoc, StoreDoc, VariantDoc } from '../db/models';
import type { WorkspaceScope } from '../db/scope';
import { HttpError, notFound } from '../http/errors';
import { contains, requireNative, requireStore } from './shared';

const { trusted } = mongoose;
type Status = 'active' | 'archived';
interface VariantFields {
  sku: string;
  label: string | null;
  priceMinor: number;
}
interface ProductFields {
  title: string;
  category: string;
  description: string;
}

const available = (balances: BalanceDoc[]) =>
  balances.reduce((sum, b) => sum + b.onHand - b.reserved, 0);
const slugOf = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '') || 'product';

export async function listProducts(scope: WorkspaceScope, query: ProductsQuery): Promise<Products> {
  const store = await requireStore(scope, query.store);
  const bySku = query.q
    ? await scope.find('Variant', { storeId: store._id, sku: trusted(contains(query.q)) })
    : [];
  const filter = {
    storeId: store._id,
    status: query.status,
    ...(query.category ? { category: query.category } : {}),
    ...(query.q
      ? { $or: [{ title: contains(query.q) }, { _id: { $in: bySku.map((v) => v.productId) } }] }
      : {}),
  };
  type Row = ProductDoc & { variants: VariantDoc[] };
  const [[result], categories] = await Promise.all([
    scope.aggregate<{ total: { n: number }[]; items: Row[] }>('Product', filter, [
      {
        $facet: {
          total: [{ $count: 'n' }],
          items: [
            { $sort: { title: 1, _id: 1 } },
            { $skip: (query.page - 1) * query.limit },
            { $limit: query.limit },
            scope.joinMany('Variant', 'productId', 'variants'),
            { $sort: { title: 1, _id: 1 } },
          ],
        },
      },
    ]),
    scope.aggregate<{ _id: string }>('Product', { storeId: store._id }, [
      { $group: { _id: '$category' } },
      { $sort: { _id: 1 } },
    ]),
  ]);
  const items = result?.items ?? [];
  const balances = await scope.find(
    'InventoryBalance',
    { variantId: trusted({ $in: items.flatMap((p) => p.variants.map((v) => v._id)) }) },
    { limit: 5000 },
  );
  return {
    items: items.map((product) => {
      const sold = product.variants.filter((v) => v.status === 'active');
      const prices = sold.map((v) => v.priceMinor);
      return {
        id: String(product._id),
        title: product.title,
        category: product.category,
        image: sold[0]?.image ?? null,
        status: product.status,
        variants: sold.length,
        minPriceMinor: prices.length ? Math.min(...prices) : null,
        maxPriceMinor: prices.length ? Math.max(...prices) : null,
        currency: store.currency as Currency,
        available: available(balances.filter((b) => sold.some((v) => v._id.equals(b.variantId)))),
      };
    }),
    total: result?.total[0]?.n ?? 0,
    categories: categories.map((c) => c._id),
  };
}

export async function getProduct(scope: WorkspaceScope, id: string): Promise<ProductDetail> {
  const product = await scope.findOne('Product', { _id: id });
  const store = product && (await scope.findOne('Store', { _id: product.storeId }));
  if (!product || !store) throw notFound('Product not found.');
  const [variants, history] = await Promise.all([
    scope.find('Variant', { productId: product._id }, { sort: { sku: 1 } }),
    scope.find(
      'AuditLog',
      { resourceType: 'product', resourceId: product._id },
      { sort: { at: -1, _id: -1 }, limit: 50 },
    ),
  ]);
  const balances = await scope.find('InventoryBalance', {
    variantId: trusted({ $in: variants.map((v) => v._id) }),
  });
  return {
    id: String(product._id),
    version: product.version,
    title: product.title,
    category: product.category,
    description: product.description,
    status: product.status,
    currency: store.currency as Currency,
    store: { slug: store.slug, name: store.name, type: store.type },
    editable: store.type === 'native' && scope.permissions.has('products:write'),
    variants: variants.map((variant) => {
      const held = balances.filter((b) => b.variantId.equals(variant._id));
      return {
        id: String(variant._id),
        version: variant.version,
        sku: variant.sku,
        label: variant.label ?? null,
        image: variant.image ?? null,
        priceMinor: variant.priceMinor,
        status: variant.status,
        onHand: held.reduce((sum, b) => sum + b.onHand, 0),
        reserved: held.reduce((sum, b) => sum + b.reserved, 0),
        available: available(held),
      };
    }),
    history: history.map((entry) => ({
      id: String(entry._id),
      summary: entry.summary,
      actor: entry.actorName,
      at: entry.at.toISOString(),
    })),
  };
}

/** Active variants for pickers, found by product title or SKU. */
export async function searchVariants(
  scope: WorkspaceScope,
  query: { store: string; q?: string | undefined },
): Promise<VariantOptions> {
  const store = await requireStore(scope, query.store);
  type Row = VariantDoc & { product: ProductDoc };
  const rows = await scope.aggregate<Row>('Variant', { storeId: store._id, status: 'active' }, [
    ...scope.join('Product', 'productId', 'product'),
    {
      $match: {
        'product.status': 'active',
        ...(query.q
          ? { $or: [{ 'product.title': contains(query.q) }, { sku: contains(query.q) }] }
          : {}),
      },
    },
    { $sort: { 'product.title': 1, sku: 1 } },
    { $limit: 20 },
  ]);
  const balances = await scope.find('InventoryBalance', {
    variantId: trusted({ $in: rows.map((v) => v._id) }),
  });
  return {
    items: rows.map((variant) => ({
      id: String(variant._id),
      sku: variant.sku,
      title: variant.label ? `${variant.product.title}, ${variant.label}` : variant.product.title,
      category: variant.product.category,
      image: variant.image ?? null,
      priceMinor: variant.priceMinor,
      currency: store.currency as Currency,
      available: available(balances.filter((b) => b.variantId.equals(variant._id))),
    })),
  };
}

const uniqueTitle = <T>(run: () => Promise<T>) =>
  uniqueField('slug', 'title', 'A product with this title already exists.', run);
const uniqueSku = <T>(path: string, run: () => Promise<T>) =>
  uniqueField('sku', path, 'This SKU is already used in this store.', run);

async function insertVariants(
  scope: WorkspaceScope,
  tx: ClientSession,
  store: StoreDoc,
  productId: Types.ObjectId,
  variants: VariantFields[],
) {
  const { _id: storeId, currency } = store;
  await scope.insert(
    'Variant',
    variants.map((variant) => ({
      ...variant,
      label: variant.label || null,
      storeId,
      productId,
      currency,
    })),
    tx,
  );
}

export async function createProduct(
  scope: WorkspaceScope,
  key: string,
  input: ProductFields & { store: string; variants: VariantFields[] },
): Promise<string> {
  const store = await requireStore(scope, input.store);
  requireNative(store);
  const { title, category, description, variants } = input;
  const run = () =>
    runOnce(scope, key, 'product.create', input, async (tx) => {
      const [created] = await scope.insert(
        'Product',
        [{ storeId: store._id, slug: slugOf(title), title, category, description }],
        tx,
      );
      const productId = created as Types.ObjectId;
      await insertVariants(scope, tx, store, productId, variants);
      await audit(scope, tx, {
        action: 'product.created',
        resourceType: 'product',
        resourceId: productId,
        summary: 'Product added',
      });
      return productId;
    });
  return uniqueTitle(() => uniqueSku('variants.0.sku', run));
}

async function findNativeProduct(scope: WorkspaceScope, tx: ClientSession, id: unknown) {
  const product = await scope.findOne('Product', { _id: id }, tx);
  const store = product && (await scope.findOne('Store', { _id: product.storeId }, tx));
  if (!product || !store) throw notFound('Product not found.');
  requireNative(store);
  return { product, store };
}

async function changeProduct(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: { version: number },
  fields: Record<string, unknown>,
  entry: { action: string; summary: string },
): Promise<string> {
  return runOnce(scope, key, `${entry.action}:${id}`, input, async (tx) => {
    const { product } = await findNativeProduct(scope, tx, id);
    const saved = await scope.update(
      'Product',
      { _id: product._id, version: input.version },
      { $set: fields, $inc: { version: 1 } },
      tx,
    );
    if (!saved) throw stale();
    await audit(scope, tx, { ...entry, resourceType: 'product', resourceId: product._id });
    return id;
  });
}

export function updateProduct(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: ProductFields & { version: number },
): Promise<string> {
  const { title, category, description } = input;
  const fields = { title, slug: slugOf(title), category, description };
  return uniqueTitle(() =>
    changeProduct(scope, key, id, input, fields, {
      action: 'product.updated',
      summary: 'Details changed',
    }),
  );
}

export function setProductStatus(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: { version: number; status: Status },
): Promise<string> {
  const { status } = input;
  return changeProduct(
    scope,
    key,
    id,
    input,
    { status },
    status === 'archived'
      ? { action: 'product.archived', summary: 'Product archived' }
      : { action: 'product.restored', summary: 'Product restored' },
  );
}

export async function addVariant(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: VariantFields,
): Promise<string> {
  return uniqueSku('sku', () =>
    runOnce(scope, key, `variant.create:${id}`, input, async (tx) => {
      const { product, store } = await findNativeProduct(scope, tx, id);
      await insertVariants(scope, tx, store, product._id, [input]);
      await audit(scope, tx, {
        action: 'variant.created',
        resourceType: 'product',
        resourceId: product._id,
        summary: `Variant ${input.sku} added`,
      });
      return id;
    }),
  );
}

/** Returns the product, because a variant is always shown inside it. */
export async function updateVariant(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: { version: number; label: string | null; priceMinor: number; status: Status },
): Promise<string> {
  return runOnce(scope, key, `variant.update:${id}`, input, async (tx) => {
    const variant = await scope.findOne('Variant', { _id: id }, tx);
    if (!variant) throw notFound('Variant not found.');
    const { product, store } = await findNativeProduct(scope, tx, variant.productId);
    const label = input.label || null;
    const saved = await scope.update(
      'Variant',
      { _id: variant._id, version: input.version },
      { $set: { label, priceMinor: input.priceMinor, status: input.status }, $inc: { version: 1 } },
      tx,
    );
    if (!saved) throw stale();
    const price = (amount: number) => formatMinor(amount, store.currency as Currency);
    const changes = [
      variant.priceMinor !== input.priceMinor &&
        `price ${price(variant.priceMinor)} to ${price(input.priceMinor)}`,
      (variant.label ?? null) !== label && 'name changed',
      variant.status !== input.status && (input.status === 'archived' ? 'archived' : 'restored'),
    ].filter(Boolean);
    if (!changes.length) {
      throw new HttpError(400, 'NO_CHANGE', 'Nothing was changed.');
    }
    await audit(scope, tx, {
      action: 'variant.updated',
      resourceType: 'product',
      resourceId: product._id,
      summary: `${variant.sku}: ${changes.join(', ')}`,
    });
    return product._id;
  });
}
