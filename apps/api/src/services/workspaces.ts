import { dayInZone, type Currency } from '@axis/commerce-domain';
import type { Workspace } from '@axis/contracts';
import type { WorkspaceScope } from '../db/scope';

export async function describeWorkspace(scope: WorkspaceScope): Promise<Workspace> {
  const now = scope.now();
  const [stores, member] = await Promise.all([
    scope.stores(),
    scope.findOne('Membership', { userId: scope.actor.id }),
  ]);
  const preferred = stores.find((store) => store._id.equals(member?.defaultStoreId ?? ''));
  return {
    slug: scope.workspace.slug,
    name: scope.workspace.name,
    demo: scope.workspace.demo,
    role: scope.role,
    permissions: [...scope.permissions],
    defaultStore: preferred?.slug ?? null,
    now: now.toISOString(),
    stores: stores.map((store) => ({
      slug: store.slug,
      name: store.name,
      type: store.type,
      shop: store.shopOpen,
      currency: store.currency as Currency,
      timezone: store.timezone,
      today: dayInZone(now, store.timezone),
    })),
  };
}
