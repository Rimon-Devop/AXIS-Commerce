import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ArrowLeftRight, CircleCheck, MapPin, TriangleAlert } from 'lucide-react';
import { MOVEMENT_TYPES } from '@axis/commerce-domain';
import type { Locations, Movements, ProductDetail, Reconciliation, Store } from '@axis/contracts';
import { get } from '../api';
import { count, plural } from '../format';
import { FilterBar, oneOf, pickStore, Select, StorePicker, useParamsState } from '../ui/filters';
import { Load } from '../ui/load';
import { NoAccess, PageHeader, useWorkspace } from '../ui/page';
import { Empty, SkeletonRows } from '../ui/states';
import { MovementRows, MOVEMENTS } from './movement-rows';
import { InventoryTabs } from './tabs';

export default function MovementsPage() {
  const { workspace, can } = useWorkspace();
  const { get: param } = useParamsState();
  const store = pickStore(workspace, param('store'));
  if (!can('inventory:read')) return <NoAccess title="Stock movements" what="inventory" />;
  if (!store) {
    return <Empty title="No stores yet">Stock appears once this workspace has a store.</Empty>;
  }
  return <Ledger key={store.slug} store={store} />;
}

/** The balance check runs on the server over the whole store. */
function LedgerCheck({ store }: { store: Store }) {
  const { workspace, api } = useWorkspace();
  const check = useQuery({
    queryKey: ['reconciliation', workspace.slug, store.slug],
    queryFn: () => get<Reconciliation>(`${api}/inventory/reconciliation`, { store: store.slug }),
  });
  if (!check.data) return null;
  const { checked, mismatches } = check.data;
  if (!checked) return null;
  return mismatches.length ? (
    <div role="alert" className="rounded-control bg-negative-tint px-4 py-2.5 text-negative">
      <p className="flex items-center gap-2 font-semibold">
        <TriangleAlert size={16} aria-hidden />
        {plural(mismatches.length, 'balance does', 'balances do')} not match the movements
      </p>
      <ul className="mt-1">
        {mismatches.map((row) => (
          <li key={`${row.sku}-${row.location}`}>
            {row.sku} at {row.location}: {row.onHand} on hand, movements add up to{' '}
            {row.ledgerOnHand}
          </li>
        ))}
      </ul>
    </div>
  ) : (
    <p className="flex items-center gap-2 text-positive">
      <CircleCheck size={16} aria-hidden />
      All {count(checked)} stock balances match their movements and open reservations.
    </p>
  );
}

function Ledger({ store }: { store: Store }) {
  const { workspace, api } = useWorkspace();
  const { get: param, update } = useParamsState();
  const type = oneOf(param('type'), MOVEMENT_TYPES);
  const locations = useQuery({
    queryKey: ['locations', workspace.slug],
    queryFn: () => get<Locations>(`${api}/locations`),
  });
  const id = (name: string) => {
    const value = param(name);
    return value && /^[0-9a-f]{24}$/.test(value) ? value : undefined;
  };
  const [location, product] = [id('location'), id('product')];
  const named = useQuery({
    queryKey: ['product', workspace.slug, product],
    queryFn: () => get<ProductDetail>(`${api}/products/${product}`),
    enabled: !!product,
  });
  const query = { store: store.slug, type, location, product };
  const movements = useInfiniteQuery({
    queryKey: ['movements', workspace.slug, query],
    queryFn: ({ pageParam }) =>
      get<Movements>(`${api}/inventory/movements`, { ...query, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });
  const clear = () => update({ type: undefined, location: undefined, product: undefined });

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        title="Stock movements"
        detail="Every change to stock, newest first. Entries are never edited or deleted."
      >
        <StorePicker
          stores={workspace.stores}
          value={store.slug}
          onChange={(slug) => update({ store: slug, product: undefined })}
        />
      </PageHeader>
      <InventoryTabs store={store.slug} />
      <LedgerCheck store={store} />
      <section aria-label="Movements" className="rounded-panel border border-line bg-panel">
        <FilterBar
          search={
            product && (
              <p className="font-medium">
                {named.data?.title ?? 'One product'}{' '}
                <button
                  type="button"
                  className="link pl-1 max-sm:min-h-11"
                  onClick={() => update({ product: undefined })}
                >
                  Show all products
                </button>
              </p>
            )
          }
          active={[type, location].filter(Boolean).length}
          onClear={() => update({ type: undefined, location: undefined })}
        >
          <Select
            label="Movement"
            icon={ArrowLeftRight}
            set={!!type}
            value={type ?? ''}
            options={[
              { value: '', label: 'Any movement' },
              ...MOVEMENT_TYPES.map((value) => ({ value, label: MOVEMENTS[value] })),
            ]}
            onChange={(value) => update({ type: value })}
          />
          <Select
            label="Location"
            icon={MapPin}
            set={!!location}
            value={location ?? ''}
            options={[
              { value: '', label: 'All locations' },
              ...(locations.data?.items ?? []).map((l) => ({ value: l.id, label: l.name })),
            ]}
            onChange={(value) => update({ location: value })}
          />
        </FilterBar>
        <Load
          query={movements}
          what="movements"
          skeleton={<SkeletonRows label="Loading movements" rows={10} />}
        >
          {(data) => {
            const rows = data.pages.flatMap((page) => page.items);
            if (!rows.length) {
              return (
                <Empty title="No movements here">
                  {type || location || product ? (
                    <button type="button" className="link" onClick={clear}>
                      Clear filters
                    </button>
                  ) : (
                    'Movements appear once stock is received.'
                  )}
                </Empty>
              );
            }
            return (
              <>
                <MovementRows rows={rows} timezone={store.timezone} full />
                {movements.hasNextPage && (
                  <div className="border-t border-line px-4 py-3 sm:px-5">
                    <button
                      type="button"
                      className="control control-small"
                      disabled={movements.isFetchingNextPage}
                      onClick={() => void movements.fetchNextPage()}
                    >
                      {movements.isFetchingNextPage ? 'Loading…' : 'Show older movements'}
                    </button>
                  </div>
                )}
              </>
            );
          }}
        </Load>
      </section>
    </div>
  );
}
