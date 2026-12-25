import mongoose, { type PipelineStage } from 'mongoose';
import type { AuditLog } from '@axis/contracts';
import type { AuditDoc, AUDITED } from '../db/models';
import type { WorkspaceScope } from '../db/scope';
import { afterCursor, encodeCursor } from './shared';

type Resource = (typeof AUDITED)[number];
const GROUPS: Record<'orders' | 'stock' | 'settings' | 'background', Resource[]> = {
  orders: ['order', 'return', 'customer', 'report'],
  stock: ['product', 'inventory', 'location'],
  settings: ['workspace', 'store', 'member', 'invitation', 'source', 'automation'],
  background: ['integration', 'import', 'job'],
};

/** Names for the entries on one page. */
async function subjects(scope: WorkspaceScope, entries: AuditDoc[]): Promise<Map<string, string>> {
  const those = (type: Resource) => ({
    _id: mongoose.trusted({
      $in: entries.filter((e) => e.resourceType === type).map((e) => e.resourceId),
    }),
  });
  const [orders, returns, products, customers] = await Promise.all([
    scope.find('Order', those('order')),
    scope.find('Return', those('return')),
    scope.find('Product', those('product')),
    scope.find('Customer', those('customer')),
  ]);
  return new Map([
    ...orders.map((row) => [String(row._id), row.orderNo] as const),
    ...returns.map((row) => [String(row._id), row.returnNo] as const),
    ...products.map((row) => [String(row._id), row.title] as const),
    ...customers.map((row) => [String(row._id), row.displayName] as const),
  ]);
}

/** What people changed, newest first. There is no route that edits or deletes an entry. */
export async function listAuditLog(
  scope: WorkspaceScope,
  query: { group?: keyof typeof GROUPS | undefined; cursor?: string | undefined; limit: number },
): Promise<AuditLog> {
  const match = query.group ? { resourceType: { $in: GROUPS[query.group] } } : {};
  const found = await scope.aggregate<AuditDoc>('AuditLog', match, [
    ...afterCursor(query.cursor, 'at'),
    { $sort: { at: -1, _id: -1 } },
    { $limit: query.limit + 1 },
  ] as PipelineStage[]);
  const items = found.slice(0, query.limit);
  const last = items.at(-1);
  const names = await subjects(scope, items);
  return {
    items: items.map((entry) => ({
      id: String(entry._id),
      at: entry.at.toISOString(),
      who: entry.actorName,
      summary: entry.summary,
      subject: names.get(String(entry.resourceId)) ?? null,
      resource: entry.resourceType,
      resourceId: String(entry.resourceId),
      correlationId: entry.requestId ?? null,
    })),
    nextCursor: found.length > query.limit && last ? encodeCursor(last.at, last._id) : null,
  };
}
