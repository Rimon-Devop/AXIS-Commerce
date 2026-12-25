import mongoose from 'mongoose';
import type { Notifications } from '@axis/contracts';
import { runOnce } from '../db/command';
import type { WorkspaceScope } from '../db/scope';
import { notFound } from '../http/errors';
import { oid } from './shared';

const { trusted } = mongoose;
const LISTED = 30;

/** People only see alerts about things their role can open. */
const mine = (scope: WorkspaceScope) => trusted({ $in: [...scope.permissions] });

export async function listNotifications(scope: WorkspaceScope): Promise<Notifications> {
  const me = oid(scope.actor.id ?? '');
  const audience = mine(scope);
  const [items, unread, stores] = await Promise.all([
    scope.find('Notification', { audience }, { sort: { at: -1, _id: -1 }, limit: LISTED }),
    scope.count('Notification', { audience, readBy: trusted({ $ne: me }) }),
    scope.stores(),
  ]);
  return {
    unread,
    items: items.map((item) => ({
      id: String(item._id),
      severity: item.severity,
      title: item.title,
      body: item.body,
      at: item.at.toISOString(),
      read: item.readBy.some((id) => id.equals(me)),
      target: { kind: item.target.kind, id: item.target.id },
      store: stores.find((store) => store._id.equals(item.storeId ?? undefined))?.slug ?? null,
    })),
  };
}

/** Read is remembered per person. Marking twice changes nothing. */
export async function markRead(scope: WorkspaceScope, key: string, id: string): Promise<void> {
  await runOnce(scope, key, `notification.read:${id}`, {}, async (tx) => {
    const found = await scope.findOne('Notification', { _id: id, audience: mine(scope) }, tx);
    if (!found) throw notFound('Notification not found.');
    const me = oid(scope.actor.id ?? '');
    if (!found.readBy.some((reader) => reader.equals(me))) {
      const readBy = [...found.readBy, me];
      await scope.update('Notification', { _id: found._id }, { $set: { readBy } }, tx);
    }
    return id;
  });
}
