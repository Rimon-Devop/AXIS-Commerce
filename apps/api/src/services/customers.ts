import mongoose, { type PipelineStage } from 'mongoose';
import { averageOrderValue, ELIGIBLE_ORDER_STATUSES, type Currency } from '@axis/commerce-domain';
import type { CustomerDetail, Customers, CustomersQuery } from '@axis/contracts';
import { audit, runOnce, stale } from '../db/command';
import type { CustomerDoc } from '../db/models';
import type { WorkspaceScope } from '../db/scope';
import { notFound } from '../http/errors';
import { orderRow, type OrderWithChannel } from './orders';
import { contains, requireStore } from './shared';

const { trusted } = mongoose;
const LISTED = 50;

/** The same definition of a sale and of net sales as the overview. */
const isSale = { status: { $in: [...ELIGIBLE_ORDER_STATUSES] } };
/** Orders from before returns existed have no such field. */
const netOf = (order: string) => ({
  $subtract: [
    `${order}.merchandiseMinor`,
    { $add: [`${order}.discountMinor`, { $ifNull: [`${order}.returnedMinor`, 0] }] },
  ],
});
const SEGMENTS = { none: 0, first: 1, returning: { $gte: 2 } } as const;
const SORTS = {
  recent: { lastOrderAt: -1, displayName: 1, _id: 1 },
  value: { netSalesMinor: -1, displayName: 1, _id: 1 },
  name: { displayName: 1, _id: 1 },
} as const;

export async function listCustomers(
  scope: WorkspaceScope,
  query: CustomersQuery,
): Promise<Customers> {
  const store = await requireStore(scope, query.store);
  const storeId = store._id;
  const byOrder = query.q
    ? await scope.find('Order', { storeId, orderNo: trusted(contains(query.q)) })
    : [];
  const match = query.q ? contains(query.q) : null;
  const filter = {
    storeId,
    ...(query.tag ? { tags: query.tag } : {}),
    ...(match
      ? {
          $or: [
            { displayName: match },
            { emailNormalized: match },
            { _id: { $in: byOrder.map((order) => order.customerId) } },
          ],
        }
      : {}),
  };
  type Row = CustomerDoc & { orderCount: number; netSalesMinor: number; lastOrderAt: Date | null };
  const [[result], tags] = await Promise.all([
    scope.aggregate<{ total: { n: number }[]; items: Row[] }>('Customer', filter, [
      scope.joinMany('Order', 'customerId', 'sales', isSale),
      {
        $set: {
          orderCount: { $size: '$sales' },
          netSalesMinor: { $sum: { $map: { input: '$sales', as: 'sale', in: netOf('$$sale') } } },
          lastOrderAt: { $max: '$sales.orderedAt' },
        },
      },
      { $unset: 'sales' },
      ...(query.segment ? [{ $match: { orderCount: SEGMENTS[query.segment] } }] : []),
      {
        $facet: {
          total: [{ $count: 'n' }],
          items: [
            { $sort: SORTS[query.sort] },
            { $skip: (query.page - 1) * query.limit },
            { $limit: query.limit },
          ],
        },
      },
    ] as PipelineStage[]),
    scope.aggregate<{ _id: string }>('Customer', { storeId }, [
      { $unwind: '$tags' },
      { $group: { _id: '$tags' } },
      { $sort: { _id: 1 } },
    ]),
  ]);
  return {
    currency: store.currency as Currency,
    items: (result?.items ?? []).map((row) => ({
      id: String(row._id),
      name: row.displayName,
      tags: row.tags,
      orderCount: row.orderCount,
      netSalesMinor: row.netSalesMinor,
      lastOrderAt: row.lastOrderAt?.toISOString() ?? null,
    })),
    total: result?.total[0]?.n ?? 0,
    tags: tags.map((tag) => tag._id),
  };
}

export async function getCustomer(scope: WorkspaceScope, id: string): Promise<CustomerDetail> {
  const customer = await scope.findOne('Customer', { _id: id });
  const store = customer && (await scope.findOne('Store', { _id: customer.storeId }));
  if (!customer || !store) throw notFound('Customer not found.');
  const customerId = customer._id;
  const [[sales], orders, orderTotal, notes, history] = await Promise.all([
    scope.aggregate<{ net: number; count: number; units: number; first: Date; last: Date }>(
      'Order',
      { customerId, ...isSale },
      [
        {
          $group: {
            _id: null,
            net: { $sum: netOf('$$ROOT') },
            count: { $sum: 1 },
            units: { $sum: '$units' },
            first: { $min: '$orderedAt' },
            last: { $max: '$orderedAt' },
          },
        },
      ],
    ),
    scope.aggregate<OrderWithChannel>('Order', { customerId }, [
      { $sort: { orderedAt: -1, _id: -1 } },
      { $limit: LISTED },
      ...scope.join('Channel', 'channelId', 'channel'),
      { $sort: { orderedAt: -1, _id: -1 } },
    ]),
    scope.count('Order', { customerId }),
    scope.find('Note', { customerId }, { sort: { at: -1, _id: -1 }, limit: 200 }),
    scope.find(
      'AuditLog',
      { resourceType: 'customer', resourceId: customerId },
      { sort: { at: -1, _id: -1 }, limit: LISTED },
    ),
  ]);
  const placed = await scope.find('AuditLog', {
    resourceType: 'order',
    action: trusted({ $in: ['order.confirmed', 'order.imported', 'order.cancelled'] }),
    resourceId: trusted({ $in: orders.map((order) => order._id) }),
  });
  const orderNo = new Map(orders.map((order) => [String(order._id), order.orderNo]));
  const STEPS: Record<string, string> = {
    'order.confirmed': 'placed',
    'order.imported': 'imported',
    'order.cancelled': 'cancelled',
  };
  const timeline = [
    ...history.map((entry) => ({ entry, summary: entry.summary })),
    ...placed.map((entry) => ({
      entry,
      summary: `Order ${orderNo.get(String(entry.resourceId)) ?? ''} ${STEPS[entry.action] ?? ''}`,
    })),
  ].sort(
    (a, b) =>
      b.entry.at.getTime() - a.entry.at.getTime() ||
      String(b.entry._id).localeCompare(String(a.entry._id)),
  );
  return {
    id: String(customerId),
    version: customer.version,
    name: customer.displayName,
    email: scope.permissions.has('customers:write') ? customer.emailNormalized : null,
    store: { slug: store.slug, name: store.name },
    tags: customer.tags,
    currency: store.currency as Currency,
    sales: {
      orderCount: sales?.count ?? 0,
      netSalesMinor: sales?.net ?? 0,
      averageOrderMinor: averageOrderValue(sales?.net ?? 0, sales?.count ?? 0),
      units: sales?.units ?? 0,
      firstOrderAt: sales?.first.toISOString() ?? null,
      lastOrderAt: sales?.last.toISOString() ?? null,
    },
    orders: orders.map(orderRow),
    orderTotal,
    notes: notes.map((note) => ({
      id: String(note._id),
      body: note.body,
      author: note.authorName,
      at: note.at.toISOString(),
    })),
    timeline: timeline.map(({ entry, summary }) => ({
      id: String(entry._id),
      summary,
      actor: entry.actorName,
      at: entry.at.toISOString(),
    })),
  };
}

/** Tags and notes live in AXIS, so customers of imported stores accept them too. */
export async function setCustomerTags(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: { version: number; tags: string[] },
): Promise<string> {
  return runOnce(scope, key, `customer.tags:${id}`, input, async (tx) => {
    const customer = await scope.findOne('Customer', { _id: id }, tx);
    if (!customer) throw notFound('Customer not found.');
    const saved = await scope.update(
      'Customer',
      { _id: customer._id, version: input.version },
      { $set: { tags: input.tags }, $inc: { version: 1 } },
      tx,
    );
    if (!saved) throw stale();
    const added = input.tags.filter((tag) => !customer.tags.includes(tag));
    const removed = customer.tags.filter((tag) => !input.tags.includes(tag));
    const changes = [
      added.length && `added ${added.join(', ')}`,
      removed.length && `removed ${removed.join(', ')}`,
    ].filter(Boolean);
    if (changes.length) {
      await audit(scope, tx, {
        action: 'customer.tagged',
        resourceType: 'customer',
        resourceId: customer._id,
        summary: `Tags: ${changes.join('; ')}`,
      });
    }
    return id;
  });
}

export async function addCustomerNote(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: { body: string },
): Promise<string> {
  return runOnce(scope, key, `customer.note:${id}`, input, async (tx) => {
    const customer = await scope.findOne('Customer', { _id: id }, tx);
    if (!customer) throw notFound('Customer not found.');
    const { id: authorId, name: authorName } = scope.actor;
    await scope.insert(
      'Note',
      [{ customerId: customer._id, body: input.body, authorId, authorName, at: scope.now() }],
      tx,
    );
    return id;
  });
}
