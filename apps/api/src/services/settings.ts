import type { Currency } from '@axis/commerce-domain';
import type { Settings } from '@axis/contracts';
import { audit, runOnce, stale } from '../db/command';
import { WorkspaceModel } from '../db/models';
import type { WorkspaceScope } from '../db/scope';
import { notFound } from '../http/errors';
import { oid, requireNative, requireStore } from './shared';

export async function getSettings(scope: WorkspaceScope): Promise<Settings> {
  // Read again, because the scope was made before a change in the same request.
  const [workspace, stores] = await Promise.all([
    WorkspaceModel.findById(scope.workspaceId).orFail().lean(),
    scope.stores(),
  ]);
  return {
    slug: workspace.slug,
    name: workspace.name,
    version: workspace.version,
    stores: stores.map((store) => ({
      id: String(store._id),
      slug: store.slug,
      name: store.name,
      type: store.type,
      currency: store.currency as Currency,
      timezone: store.timezone,
      shippingMinor: store.shippingMinor,
      taxBasisPoints: store.taxBasisPoints,
      shopOpen: store.shopOpen,
      version: store.version,
    })),
  };
}

export async function renameWorkspace(
  scope: WorkspaceScope,
  key: string,
  { version, name }: { version: number; name: string },
): Promise<void> {
  await runOnce(scope, key, 'workspace.rename', { version, name }, async (tx) => {
    const changed = await WorkspaceModel.updateOne(
      { _id: scope.workspaceId, version },
      { $set: { name }, $inc: { version: 1 } },
      { session: tx },
    );
    if (!changed.matchedCount) throw stale();
    await audit(scope, tx, {
      action: 'workspace.renamed',
      resourceType: 'workspace',
      resourceId: scope.workspaceId,
      summary: `Workspace renamed to ${name}`,
    });
    return scope.workspaceId;
  });
}

interface StoreChange {
  version: number;
  name: string;
  rates?: { shippingMinor: number; taxBasisPoints: number; shopOpen: boolean } | undefined;
}
/** Only new orders use new rates. Placed orders keep the amounts they were placed with. */
export async function updateStore(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: StoreChange,
): Promise<void> {
  if (!(await scope.findOne('Store', { _id: oid(id) }))) throw notFound('Store not found.');
  await runOnce(scope, key, `store.update:${id}`, input, async (tx) => {
    const store = await scope.findOne('Store', { _id: oid(id) }, tx);
    if (!store) throw notFound('Store not found.');
    if (input.rates) requireNative(store);
    const changed = await scope.update(
      'Store',
      { _id: store._id, version: input.version },
      { $set: { name: input.name, ...input.rates }, $inc: { version: 1 } },
      tx,
    );
    if (!changed) throw stale();
    const { rates } = input;
    const parts = [
      store.name !== input.name && `renamed to ${input.name}`,
      rates && store.shippingMinor !== rates.shippingMinor && 'shipping changed',
      rates && store.taxBasisPoints !== rates.taxBasisPoints && 'tax changed',
      rates &&
        store.shopOpen !== rates.shopOpen &&
        (rates.shopOpen ? 'shop opened' : 'shop closed'),
    ].filter(Boolean);
    await audit(scope, tx, {
      action: 'store.updated',
      resourceType: 'store',
      resourceId: store._id,
      summary: `${store.name}: ${parts.join(', ') || 'saved without a change'}`,
    });
    return id;
  });
}

export async function savePreferences(
  scope: WorkspaceScope,
  key: string,
  { defaultStore }: { defaultStore: string },
): Promise<void> {
  const store = await requireStore(scope, defaultStore);
  await runOnce(scope, key, 'preferences.save', { defaultStore }, async (tx) => {
    const own = { userId: scope.actor.id };
    await scope.update('Membership', own, { $set: { defaultStoreId: store._id } }, tx);
    return store._id;
  });
}
