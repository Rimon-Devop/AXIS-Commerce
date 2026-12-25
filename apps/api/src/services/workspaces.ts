import { dayInZone, type Currency } from '@axis/commerce-domain';
import type { Workspace } from '@axis/contracts';
import type { WorkspaceScope } from '../db/scope';

export async function describeWorkspace(scope: WorkspaceScope): Promise<Workspace> {
  const now = scope.now();
  const stores = await scope.stores();
  return {
    slug: scope.workspace.slug,
    name: scope.workspace.name,
    demo: scope.workspace.demo,
    role: scope.role,
    permissions: [...scope.permissions],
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
