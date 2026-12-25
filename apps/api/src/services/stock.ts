import type { ClientSession, Types } from 'mongoose';
import { changeStock, lowSince, type MovementType, type Stock } from '@axis/commerce-domain';
import type { BalanceDoc } from '../db/models';
import type { WorkspaceScope } from '../db/scope';
import { stale } from '../db/command';
import { noteLowStock } from './automations';

interface StockMove {
  balance: BalanceDoc;
  type: MovementType;
  change: Stock;
  orderId?: Types.ObjectId;
  transferId?: Types.ObjectId;
  reason?: string;
}

/**
 * Every stock change goes through here. It updates the balance and appends the
 * matching ledger entry in the caller's transaction. The version in the filter
 * means a balance that changed since it was read is never overwritten.
 * Returns null, changing nothing, when there is not enough stock.
 */
export async function moveStock(
  scope: WorkspaceScope,
  tx: ClientSession,
  move: StockMove,
): Promise<BalanceDoc | null> {
  const { balance, change } = move;
  const next = changeStock(balance, change);
  if (!next) return null;
  const updated = await scope.update(
    'InventoryBalance',
    { _id: balance._id, version: balance.version },
    {
      $set: {
        ...next,
        lowSince: lowSince(next, balance.reorderPoint, balance.lowSince, scope.now()),
      },
      $inc: { version: 1 },
    },
    tx,
  );
  if (!updated) throw stale();
  await noteLowStock(scope, tx, balance, updated);
  await scope.insert(
    'Movement',
    [
      {
        storeId: balance.storeId,
        variantId: balance.variantId,
        locationId: balance.locationId,
        type: move.type,
        onHandChange: change.onHand,
        reservedChange: change.reserved,
        onHandAfter: next.onHand,
        reservedAfter: next.reserved,
        orderId: move.orderId ?? null,
        transferId: move.transferId ?? null,
        reason: move.reason ?? null,
        actorId: scope.actor.id,
        actorName: scope.actor.name,
        at: scope.now(),
      },
    ],
    tx,
  );
  return updated;
}

/** The balance for a variant at a location, created empty when there is none yet. */
export async function openBalance(
  scope: WorkspaceScope,
  tx: ClientSession,
  at: { storeId: Types.ObjectId; variantId: Types.ObjectId; locationId: Types.ObjectId },
): Promise<BalanceDoc> {
  const existing = await scope.findOne('InventoryBalance', at, tx);
  if (existing) return existing;
  await scope.insert('InventoryBalance', [{ ...at, onHand: 0, reserved: 0, reorderPoint: 0 }], tx);
  return (await scope.findOne('InventoryBalance', at, tx)) as BalanceDoc;
}
