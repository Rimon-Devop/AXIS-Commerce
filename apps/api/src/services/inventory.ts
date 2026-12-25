import mongoose, { type ClientSession, type PipelineStage } from 'mongoose';
import type {
  AdjustInput,
  Inventory,
  InventoryQuery,
  Locations,
  Movements,
  MovementsQuery,
  ReceiveInput,
  Reconciliation,
  TransferInput,
} from '@axis/contracts';
import { audit, runOnce, stale, uniqueField } from '../db/command';
import type { BalanceDoc, MovementDoc } from '../db/models';
import type { WorkspaceScope } from '../db/scope';
import { HttpError, notFound } from '../http/errors';
import { afterCursor, contains, encodeCursor, oid, requireNative, requireStore } from './shared';
import { noteLowStock } from './automations';
import { moveStock, openBalance } from './stock';

const { trusted } = mongoose;
const units = (n: number) => `${n} ${n === 1 ? 'unit' : 'units'}`;

export async function listInventory(
  scope: WorkspaceScope,
  query: InventoryQuery,
): Promise<Inventory> {
  const store = await requireStore(scope, query.store);
  const byName = { 'product.title': 1, 'variant.sku': 1, 'location.priority': 1, _id: 1 } as const;
  type Row = Inventory['items'][number] & { _id: mongoose.Types.ObjectId };
  const [result] = await scope.aggregate<{
    total: { n: number; scale: number }[];
    items: Row[];
  }>(
    'InventoryBalance',
    { storeId: store._id, ...(query.location ? { locationId: oid(query.location) } : {}) },
    [
      ...scope.join('Variant', 'variantId', 'variant'),
      ...scope.join('Product', 'variant.productId', 'product'),
      ...scope.join('Location', 'locationId', 'location'),
      ...(query.q
        ? [
            {
              $match: {
                $or: [{ 'product.title': contains(query.q) }, { 'variant.sku': contains(query.q) }],
              },
            },
          ]
        : []),
      { $set: { available: { $subtract: ['$onHand', '$reserved'] } } },
      {
        $set: {
          state: {
            $switch: {
              branches: [
                { case: { $lte: ['$available', 0] }, then: 'out' },
                { case: { $lte: ['$available', '$reorderPoint'] }, then: 'low' },
              ],
              default: 'ok',
            },
          },
        },
      },
      // Archived stock is listed, but it is never something to restock.
      ...(query.state
        ? [
            {
              $match: {
                state: query.state,
                'variant.status': 'active',
                'product.status': 'active',
              },
            },
          ]
        : []),
      {
        $facet: {
          total: [
            {
              $group: {
                _id: null,
                n: { $sum: 1 },
                scale: { $max: { $max: ['$onHand', '$reorderPoint'] } },
              },
            },
          ],
          items: [
            { $sort: byName },
            { $skip: (query.page - 1) * query.limit },
            { $limit: query.limit },
            {
              $project: {
                _id: 1,
                version: 1,
                onHand: 1,
                reserved: 1,
                available: 1,
                reorderPoint: 1,
                state: 1,
                variantId: { $toString: '$variantId' },
                productId: { $toString: '$variant.productId' },
                sku: '$variant.sku',
                product: '$product.title',
                variant: '$variant.label',
                category: '$product.category',
                image: { $ifNull: ['$variant.image', null] },
                location: { id: { $toString: '$location._id' }, name: '$location.name' },
              },
            },
          ],
        },
      },
    ] as PipelineStage[],
  );
  return {
    items: (result?.items ?? []).map(({ _id, ...row }) => ({ ...row, id: String(_id) })),
    total: result?.total[0]?.n ?? 0,
    scale: result?.total[0]?.scale ?? 0,
  };
}

export async function listMovements(
  scope: WorkspaceScope,
  query: MovementsQuery,
): Promise<Movements> {
  const store = await requireStore(scope, query.store);
  const only = query.product
    ? await scope.find('Variant', { storeId: store._id, productId: query.product })
    : null;
  const rows = await scope.aggregate<MovementDoc>(
    'Movement',
    {
      storeId: store._id,
      ...(query.type ? { type: query.type } : {}),
      ...(query.location ? { locationId: oid(query.location) } : {}),
      ...(only ? { variantId: { $in: only.map((v) => v._id) } } : {}),
    },
    [
      ...afterCursor(query.cursor, 'at'),
      { $sort: { at: -1, _id: -1 } },
      { $limit: query.limit + 1 },
    ],
  );
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  const among = (ids: unknown[]) => ({ _id: trusted({ $in: ids }) });
  const [variants, locations, orders] = await Promise.all([
    scope.find('Variant', among(page.map((m) => m.variantId))),
    scope.find('Location', {}),
    scope.find('Order', among(page.flatMap((m) => (m.orderId ? [m.orderId] : [])))),
  ]);
  const products = await scope.find('Product', among(variants.map((v) => v.productId)));
  return {
    items: page.map((move) => {
      const variant = variants.find((v) => v._id.equals(move.variantId));
      const product = products.find((p) => variant && p._id.equals(variant.productId));
      const order = orders.find((o) => move.orderId && o._id.equals(move.orderId));
      const title = product?.title ?? '';
      return {
        id: String(move._id),
        at: move.at.toISOString(),
        type: move.type,
        productId: String(product?._id ?? ''),
        title: variant?.label ? `${title}, ${variant.label}` : title,
        sku: variant?.sku ?? '',
        location: locations.find((l) => l._id.equals(move.locationId))?.name ?? '',
        onHandChange: move.onHandChange,
        reservedChange: move.reservedChange,
        onHandAfter: move.onHandAfter,
        reservedAfter: move.reservedAfter,
        order: order ? { id: String(order._id), orderNo: order.orderNo } : null,
        reason: move.reason ?? null,
        actor: move.actorName,
      };
    }),
    nextCursor: rows.length > query.limit && last ? encodeCursor(last.at, last._id) : null,
  };
}

/** Compares every balance with the sum of its ledger and its open reservations. */
export async function reconcile(
  scope: WorkspaceScope,
  query: { store: string },
): Promise<Reconciliation> {
  const store = await requireStore(scope, query.store);
  const filter = { storeId: store._id };
  const place = { variantId: '$variantId', locationId: '$locationId' };
  type Key = { variantId: unknown; locationId: unknown };
  const [balances, ledger, held, variants, locations] = await Promise.all([
    scope.find('InventoryBalance', filter, { limit: 0 }),
    scope.aggregate<{ _id: Key; onHand: number; reserved: number }>('Movement', filter, [
      {
        $group: {
          _id: place,
          onHand: { $sum: '$onHandChange' },
          reserved: { $sum: '$reservedChange' },
        },
      },
    ]),
    scope.aggregate<{ _id: Key; open: number }>('Reservation', filter, [
      {
        $group: {
          _id: place,
          open: {
            $sum: {
              $subtract: ['$quantity', { $add: ['$fulfilledQuantity', '$releasedQuantity'] }],
            },
          },
        },
      },
    ]),
    scope.find('Variant', filter, { limit: 0 }),
    scope.find('Location', {}),
  ]);
  const key = (k: Key) => `${String(k.variantId)}:${String(k.locationId)}`;
  const moved = new Map(ledger.map((row) => [key(row._id), row]));
  const open = new Map(held.map((row) => [key(row._id), row.open]));
  return {
    checked: balances.length,
    mismatches: balances
      .map((balance) => ({
        sku: variants.find((v) => v._id.equals(balance.variantId))?.sku ?? '',
        location: locations.find((l) => l._id.equals(balance.locationId))?.name ?? '',
        onHand: balance.onHand,
        ledgerOnHand: moved.get(key(balance))?.onHand ?? 0,
        reserved: balance.reserved,
        ledgerReserved: moved.get(key(balance))?.reserved ?? 0,
        openReservations: open.get(key(balance)) ?? 0,
      }))
      .filter(
        (row) =>
          row.onHand !== row.ledgerOnHand ||
          row.reserved !== row.ledgerReserved ||
          row.reserved !== row.openReservations,
      ),
  };
}

// Commands

/** Marks a delivery on the location, which also proves it is open. */
async function requireOpenLocation(scope: WorkspaceScope, tx: ClientSession, id: string) {
  const location = await scope.update(
    'Location',
    { _id: id, active: true },
    { $inc: { deliveries: 1 } },
    tx,
  );
  if (location) return location;
  if (!(await scope.findOne('Location', { _id: id }, tx))) throw notFound('Location not found.');
  throw new HttpError(409, 'LOCATION_CLOSED', 'This location is closed and cannot take stock.');
}

async function requireBalance(
  scope: WorkspaceScope,
  tx: ClientSession,
  id: string,
  version: number,
): Promise<BalanceDoc> {
  const balance = await scope.findOne('InventoryBalance', { _id: id }, tx);
  const store = balance && (await scope.findOne('Store', { _id: balance.storeId }, tx));
  if (!balance || !store) throw notFound('Stock record not found.');
  requireNative(store);
  if (balance.version !== version) throw stale();
  return balance;
}

const notEnough = (balance: BalanceDoc, path: string) => {
  const message = `Only ${units(balance.onHand - balance.reserved)} are available. ${balance.reserved} of ${balance.onHand} on hand are held for orders.`;
  return new HttpError(409, 'INSUFFICIENT_STOCK', message, [{ path, message }]);
};

export async function receiveStock(
  scope: WorkspaceScope,
  key: string,
  input: ReceiveInput,
): Promise<string> {
  const store = await requireStore(scope, input.store);
  requireNative(store);
  return runOnce(scope, key, 'stock.receive', input, async (tx) => {
    const variant = await scope.findOne(
      'Variant',
      { _id: input.variantId, storeId: store._id },
      tx,
    );
    const product = variant && (await scope.findOne('Product', { _id: variant.productId }, tx));
    if (!variant || !product) throw notFound('Product not found.');
    if (variant.status !== 'active' || product.status !== 'active') {
      throw new HttpError(409, 'ARCHIVED', 'Restore this product before receiving stock.');
    }
    const location = await requireOpenLocation(scope, tx, input.locationId);
    const balance = await openBalance(scope, tx, {
      storeId: store._id,
      variantId: variant._id,
      locationId: location._id,
    });
    await moveStock(scope, tx, {
      balance,
      type: 'received',
      change: { onHand: input.quantity, reserved: 0 },
      reason: input.reason,
    });
    await audit(scope, tx, {
      action: 'stock.received',
      resourceType: 'inventory',
      resourceId: balance._id,
      summary: `${units(input.quantity)} of ${variant.sku} received at ${location.name}`,
    });
    return balance._id;
  });
}

export async function adjustStock(
  scope: WorkspaceScope,
  key: string,
  input: AdjustInput,
): Promise<string> {
  return runOnce(scope, key, 'stock.adjust', input, async (tx) => {
    const balance = await requireBalance(scope, tx, input.balanceId, input.version);
    const moved = await moveStock(scope, tx, {
      balance,
      type: 'adjusted',
      change: { onHand: input.change, reserved: 0 },
      reason: input.reason,
    });
    if (!moved) throw notEnough(balance, 'change');
    await audit(scope, tx, {
      action: 'stock.adjusted',
      resourceType: 'inventory',
      resourceId: balance._id,
      summary: `On hand changed by ${input.change}: ${input.reason}`,
    });
    return balance._id;
  });
}

/** Two linked ledger entries in one transaction, so units never vanish or double. */
export async function transferStock(
  scope: WorkspaceScope,
  key: string,
  input: TransferInput,
): Promise<string> {
  return runOnce(scope, key, 'stock.transfer', input, async (tx) => {
    const from = await requireBalance(scope, tx, input.balanceId, input.version);
    if (String(from.locationId) === input.toLocationId) {
      const message = 'Choose a different location.';
      throw new HttpError(400, 'SAME_LOCATION', message, [{ path: 'toLocationId', message }]);
    }
    const location = await requireOpenLocation(scope, tx, input.toLocationId);
    const to = await openBalance(scope, tx, {
      storeId: from.storeId,
      variantId: from.variantId,
      locationId: location._id,
    });
    const link = { transferId: new mongoose.Types.ObjectId(), reason: input.reason };
    const sent = await moveStock(scope, tx, {
      balance: from,
      type: 'transferredOut',
      change: { onHand: -input.quantity, reserved: 0 },
      ...link,
    });
    if (!sent) throw notEnough(from, 'quantity');
    await moveStock(scope, tx, {
      balance: to,
      type: 'transferredIn',
      change: { onHand: input.quantity, reserved: 0 },
      ...link,
    });
    await audit(scope, tx, {
      action: 'stock.transferred',
      resourceType: 'inventory',
      resourceId: from._id,
      summary: `${units(input.quantity)} moved to ${location.name}: ${input.reason}`,
    });
    return to._id;
  });
}

export async function setReorderPoint(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: { version: number; reorderPoint: number },
): Promise<string> {
  return runOnce(scope, key, `stock.reorder:${id}`, input, async (tx) => {
    const balance = await requireBalance(scope, tx, id, input.version);
    const { reorderPoint } = input;
    const low = balance.onHand - balance.reserved <= reorderPoint;
    const updated = await scope.update(
      'InventoryBalance',
      { _id: balance._id },
      {
        $set: { reorderPoint, lowSince: low ? (balance.lowSince ?? scope.now()) : null },
        $inc: { version: 1 },
      },
      tx,
    );
    if (updated) await noteLowStock(scope, tx, balance, updated);
    await audit(scope, tx, {
      action: 'stock.reorder',
      resourceType: 'inventory',
      resourceId: balance._id,
      summary: `Reorder point changed from ${balance.reorderPoint} to ${reorderPoint}`,
    });
    return balance._id;
  });
}

// Locations

export async function listLocations(scope: WorkspaceScope): Promise<Locations> {
  const [locations, totals] = await Promise.all([
    scope.find('Location', {}, { sort: { priority: 1, _id: 1 } }),
    scope.aggregate<{ _id: mongoose.Types.ObjectId; units: number; skus: number }>(
      'InventoryBalance',
      { onHand: { $gt: 0 } },
      [{ $group: { _id: '$locationId', units: { $sum: '$onHand' }, skus: { $sum: 1 } } }],
    ),
  ]);
  return {
    items: locations.map((location) => {
      const held = totals.find((row) => row._id.equals(location._id));
      return {
        id: String(location._id),
        version: location.version,
        code: location.code,
        name: location.name,
        active: location.active,
        units: held?.units ?? 0,
        skus: held?.skus ?? 0,
      };
    }),
  };
}

export async function createLocation(
  scope: WorkspaceScope,
  key: string,
  input: { code: string; name: string },
): Promise<string> {
  return uniqueField('code', 'code', 'This code is already used.', () =>
    runOnce(scope, key, 'location.create', input, async (tx) => {
      const existing = await scope.find('Location', {}, { tx });
      const priority = Math.max(-1, ...existing.map((l) => l.priority)) + 1;
      const [id] = await scope.insert('Location', [{ ...input, active: true, priority }], tx);
      await audit(scope, tx, {
        action: 'location.created',
        resourceType: 'location',
        resourceId: id,
        summary: `${input.name} added`,
      });
      return id as mongoose.Types.ObjectId;
    }),
  );
}

export async function updateLocation(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: { version: number; name: string; active: boolean },
): Promise<string> {
  return runOnce(scope, key, `location.update:${id}`, input, async (tx) => {
    const location = await scope.findOne('Location', { _id: id }, tx);
    if (!location) throw notFound('Location not found.');
    const { name, active } = input;
    const saved = await scope.update(
      'Location',
      { _id: location._id, version: input.version },
      { $set: { name, active }, $inc: { version: 1 } },
      tx,
    );
    if (!saved) throw stale();
    const holding = await scope.findOne(
      'InventoryBalance',
      { locationId: location._id, onHand: trusted({ $gt: 0 }) },
      tx,
    );
    if (location.active && !active && holding) {
      throw new HttpError(
        409,
        'LOCATION_IN_USE',
        'Move the stock out before closing this location.',
      );
    }
    const state = location.active === active ? 'renamed' : active ? 'reopened' : 'closed';
    await audit(scope, tx, {
      action: `location.${state}`,
      resourceType: 'location',
      resourceId: location._id,
      summary: `${name} ${state}`,
    });
    return id;
  });
}
