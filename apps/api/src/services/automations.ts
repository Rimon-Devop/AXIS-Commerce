import mongoose, { type ClientSession } from 'mongoose';
import { addDays, dayInZone, formatMinor, stockState, type Currency } from '@axis/commerce-domain';
import type { Automations, DailySummary, UpdateAutomations } from '@axis/contracts';
import { audit, runOnce, stale } from '../db/command';
import type { BalanceDoc } from '../db/models';
import type { WorkspaceScope } from '../db/scope';
import type { Handler } from '../worker/engine';
import { JobError } from '../woocommerce/errors';
import { getSummary, lowStockCounts } from './dashboard';
import { enqueue, notify } from './jobs';

const { trusted } = mongoose;
const LISTED = 14;

const settings = (scope: WorkspaceScope, tx?: ClientSession) => scope.findOne('Automation', {}, tx);

/**
 * Asks for an alert when available stock falls to its reorder point. While it
 * stays there nothing more is sent. After a recovery the next fall counts again.
 */
export async function noteLowStock(
  scope: WorkspaceScope,
  tx: ClientSession,
  before: BalanceDoc,
  after: BalanceDoc,
): Promise<void> {
  if (before.lowSince || !after.lowSince) return;
  if (!(await settings(scope, tx))?.lowStock) return;
  const variant = await scope.findOne('Variant', { _id: after.variantId }, tx);
  await enqueue(scope, tx, {
    type: 'lowStock',
    key: `low:${String(after._id)}:${after.version}`,
    title: `Low-stock alert for ${variant?.sku ?? 'a product'}`,
    subjectId: after._id,
  });
}

export const lowStockHandler: Handler = {
  async run({ scope, job }) {
    const balance = await scope.findOne('InventoryBalance', { _id: job.subjectId });
    const [variant, location] = balance
      ? await Promise.all([
          scope.findOne('Variant', { _id: balance.variantId }),
          scope.findOne('Location', { _id: balance.locationId }),
        ])
      : [];
    const product = variant && (await scope.findOne('Product', { _id: variant.productId }));
    if (!balance || !variant || !location || !product) {
      throw new JobError('invalid', 'This stock no longer exists.');
    }
    const available = balance.onHand - balance.reserved;
    const state = stockState(available, balance.reorderPoint);
    return async (tx) => {
      if (state === 'ok') return 'Stock had already recovered, so nobody was told';
      const title = variant.label ? `${product.title}, ${variant.label}` : product.title;
      await notify(scope, tx, {
        key: job.key,
        severity: state === 'out' ? 'critical' : 'warning',
        title: state === 'out' ? `${title} is out of stock` : `${title} is running low`,
        body: `${available} available at ${location.name}. The reorder point is ${balance.reorderPoint}.`,
        audience: 'inventory:read',
        target: { kind: 'inventory', id: variant.sku },
        storeId: balance.storeId,
      });
      return `Alert shown: ${available} available at ${location.name}`;
    };
  },
};

/** The last day that is over in the workspace's first store. */
async function finishedDay(scope: WorkspaceScope): Promise<string | null> {
  const [store] = await scope.stores();
  return store ? addDays(dayInZone(scope.now(), store.timezone), -1) : null;
}

/** Asks for yesterday's summary once. Does nothing when it was asked for before. */
export async function planSummary(scope: WorkspaceScope, tx: ClientSession): Promise<void> {
  const day = await finishedDay(scope);
  if (!day || !(await settings(scope, tx))?.dailySummary) return;
  await enqueue(scope, tx, { type: 'summary', key: `summary:${day}`, title: `Summary of ${day}` });
}

export const summaryHandler: Handler = {
  async run({ scope, job }) {
    const day = job.key.slice('summary:'.length);
    const stores: DailySummary['stores'] = [];
    for (const store of await scope.stores()) {
      const query = { store: store.slug, from: day, to: day };
      const [summary, stock] = await Promise.all([
        getSummary(scope, query),
        lowStockCounts(scope, store),
      ]);
      const { current, openFulfillment } = summary;
      stores.push({
        name: store.name,
        currency: store.currency as Currency,
        orderCount: current.orderCount,
        netSalesMinor: current.netSalesMinor,
        open: openFulfillment.count,
        late: openFulfillment.lateCount,
        ...stock,
      });
    }
    const stoppedJobs = await scope.count('Job', { state: trusted({ $in: ['failed', 'dead'] }) });
    return async (tx) => {
      if (!(await scope.findOne('DailySummary', { day }, tx))) {
        const at = scope.eventTime();
        await scope.insert('DailySummary', [{ day, at, stores, stoppedJobs }], tx);
      }
      // Each store on its own, because amounts in different currencies are never added.
      const sales = stores.map(
        (store) =>
          `${store.name}: ${store.orderCount} ${store.orderCount === 1 ? 'order' : 'orders'}, ${formatMinor(store.netSalesMinor, store.currency)} net.`,
      );
      await notify(scope, tx, {
        key: job.key,
        severity: 'info',
        title: `Summary of ${day}`,
        body: sales.join(' '),
        audience: 'reports:read',
        target: { kind: 'summary', id: day },
      });
      return `${stores.length} ${stores.length === 1 ? 'store' : 'stores'} summed up`;
    };
  },
};

export async function getAutomations(scope: WorkspaceScope): Promise<Automations> {
  const [current, summaries] = await Promise.all([
    settings(scope),
    scope.find('DailySummary', {}, { sort: { day: -1 }, limit: LISTED }),
  ]);
  return {
    version: current?.version ?? 0,
    lowStock: current?.lowStock ?? false,
    dailySummary: current?.dailySummary ?? false,
    summaries: summaries.map(({ _id, day, at, stores, stoppedJobs }) => ({
      id: String(_id),
      day,
      at: at.toISOString(),
      stores: stores.map((store) => ({ ...store, currency: store.currency as Currency })),
      stoppedJobs,
    })),
  };
}

export async function updateAutomations(
  scope: WorkspaceScope,
  key: string,
  input: UpdateAutomations,
): Promise<void> {
  await runOnce(scope, key, 'automations.edit', input, async (tx) => {
    const { version, ...fields } = input;
    const saved = await scope.update(
      'Automation',
      { version },
      { $set: fields, $inc: { version: 1 } },
      tx,
    );
    if (!saved) throw stale();
    const word = (on: boolean) => (on ? 'on' : 'off');
    await audit(scope, tx, {
      action: 'automations.changed',
      resourceType: 'automation',
      resourceId: saved._id,
      summary: `Low-stock alerts ${word(input.lowStock)}, daily summary ${word(input.dailySummary)}`,
    });
    return saved._id;
  });
}
