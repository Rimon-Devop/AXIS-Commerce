import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Ellipsis, MapPin, PackagePlus, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import type { Inventory, InventoryRow, Locations, Store } from '@axis/contracts';
import { get } from '../api';
import { count } from '../format';
import {
  FilterBar,
  oneOf,
  PAGE_SIZE,
  Pager,
  pickStore,
  readPage,
  SearchBox,
  Select,
  StorePicker,
  useParamsState,
} from '../ui/filters';
import { Load } from '../ui/load';
import { NoAccess, PageHeader, useWorkspace } from '../ui/page';
import { Popup } from '../ui/popup';
import { ProductMark } from '../ui/product-mark';
import { Empty, SkeletonRows } from '../ui/states';
import { StockLegend, StockLine } from '../ui/stock-line';
import { StockTag } from '../ui/status';
import { AdjustDialog, ReceiveDialog, ReorderDialog, TransferDialog } from './dialogs';
import { InventoryTabs } from './tabs';

const LEVELS = [
  { value: '', label: 'Any stock level' },
  { value: 'ok', label: 'In stock' },
  { value: 'low', label: 'Low' },
  { value: 'out', label: 'Out of stock' },
] as const;

export default function InventoryPage() {
  const { workspace, can } = useWorkspace();
  const { get: param } = useParamsState();
  const store = pickStore(workspace, param('store'));
  if (!can('inventory:read')) return <NoAccess title="Inventory" what="inventory" />;
  if (!store) {
    return <Empty title="No stores yet">Stock appears once this workspace has a store.</Empty>;
  }
  return <Stock key={store.slug} store={store} />;
}

type Action = 'adjust' | 'transfer' | 'reorder';
type Open = { kind: 'receive' } | { kind: Action; row: InventoryRow } | null;

function Stock({ store }: { store: Store }) {
  const { workspace, api, can } = useWorkspace();
  const { get: param, update } = useParamsState();
  const canWrite = can('inventory:write') && store.type === 'native';
  const [open, setOpen] = useState<Open>(canWrite && param('receive') ? { kind: 'receive' } : null);
  const locations = useQuery({
    queryKey: ['locations', workspace.slug],
    queryFn: () => get<Locations>(`${api}/locations`),
  });
  const places = locations.data?.items ?? [];
  const state = oneOf(
    param('state'),
    LEVELS.map((level) => level.value),
  );
  const location = places.find((place) => place.id === param('location'))?.id;
  const q = param('q')?.slice(0, 60);
  const page = readPage(param('page'));
  const query = {
    store: store.slug,
    q,
    location,
    state,
    page: String(page),
    limit: String(PAGE_SIZE),
  };
  const stock = useQuery({
    queryKey: ['inventory', workspace.slug, query],
    queryFn: () => get<Inventory>(`${api}/inventory`, query),
    placeholderData: keepPreviousData,
  });
  const close = () => {
    setOpen(null);
    if (param('receive')) update({ receive: undefined });
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        title="Inventory"
        detail={
          store.type === 'imported'
            ? `Imported from ${store.name}. Stock levels are read-only here.`
            : 'Available stock is what is on hand minus what orders have reserved.'
        }
      >
        <StorePicker
          stores={workspace.stores}
          value={store.slug}
          onChange={(slug) => update({ store: slug })}
        />
        {canWrite && (
          <button
            type="button"
            className="control control-primary max-sm:flex-1"
            onClick={() => setOpen({ kind: 'receive' })}
          >
            <PackagePlus size={16} aria-hidden />
            Receive stock
          </button>
        )}
      </PageHeader>
      <InventoryTabs store={store.slug} />

      <section aria-label="Stock list" className="rounded-panel border border-line bg-panel">
        <FilterBar
          search={
            <SearchBox
              label="Product or SKU"
              value={q ?? ''}
              onChange={(value) => update({ q: value })}
            />
          }
          active={[location, state].filter(Boolean).length}
          onClear={() => update({ location: undefined, state: undefined })}
          aside={<StockLegend />}
        >
          <Select
            label="Location"
            icon={MapPin}
            set={!!location}
            value={location ?? ''}
            options={[
              { value: '', label: 'All locations' },
              ...places.map((place) => ({ value: place.id, label: place.name })),
            ]}
            onChange={(value) => update({ location: value })}
          />
          <Select
            label="Stock level"
            icon={TriangleAlert}
            set={!!state}
            value={state ?? ''}
            options={LEVELS}
            onChange={(value) => update({ state: value })}
          />
        </FilterBar>
        <Load query={stock} what="stock" skeleton={<SkeletonRows label="Loading stock" rows={8} />}>
          {(data) =>
            data.items.length ? (
              <>
                <Rows
                  data={data}
                  {...(canWrite ? { onAction: (kind, row) => setOpen({ kind, row }) } : {})}
                />
                <Pager
                  page={page}
                  total={data.total}
                  noun="stock lines"
                  onPage={(next) => update({ page: next > 1 ? String(next) : undefined })}
                />
              </>
            ) : q || location || state || page > 1 ? (
              <Empty title="No stock matches">
                <button
                  type="button"
                  className="link"
                  onClick={() => update({ q: undefined, location: undefined, state: undefined })}
                >
                  Clear search and filters
                </button>
              </Empty>
            ) : (
              <Empty title="No stock yet">
                {canWrite ? 'Receive your first delivery to start.' : 'Stock levels appear here.'}
              </Empty>
            )
          }
        </Load>
      </section>

      {open?.kind === 'receive' && (
        <ReceiveDialog store={store} locations={places} onClose={close} />
      )}
      {open && open.kind !== 'receive' && (
        <RowDialog open={open} rows={stock.data?.items ?? []} places={places} onClose={close} />
      )}
    </div>
  );
}

function RowDialog({
  open,
  rows,
  places,
  onClose,
}: {
  open: { kind: Action; row: InventoryRow };
  rows: InventoryRow[];
  places: Locations['items'];
  onClose: () => void;
}) {
  // After a conflict the list is fresh, so the dialog continues with the new version.
  const row = rows.find((item) => item.id === open.row.id) ?? open.row;
  if (open.kind === 'adjust') return <AdjustDialog row={row} onClose={onClose} />;
  if (open.kind === 'reorder') return <ReorderDialog row={row} onClose={onClose} />;
  return <TransferDialog row={row} locations={places} onClose={onClose} />;
}

function RowMenu({
  row,
  onAction,
}: {
  row: InventoryRow;
  onAction: (kind: Action, row: InventoryRow) => void;
}) {
  const actions: [Action, string][] = [
    ['adjust', 'Adjust stock'],
    ['transfer', 'Transfer'],
    ['reorder', 'Set reorder point'],
  ];
  return (
    <Popup
      label="Actions"
      triggerLabel={`Actions for ${row.sku} at ${row.location.name}`}
      triggerClass="grid size-9 place-items-center rounded-control hover:bg-canvas max-sm:size-11"
      panelClass="right-0 w-48 p-1.5"
      trigger={<Ellipsis size={18} aria-hidden />}
    >
      {(close) => (
        <ul>
          {actions.map(([kind, label]) => (
            <li key={kind}>
              <button
                type="button"
                className="min-h-10 w-full rounded-md px-2.5 text-left hover:bg-canvas max-sm:min-h-11"
                onClick={() => {
                  close();
                  onAction(kind, row);
                }}
              >
                {label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Popup>
  );
}

function Rows({
  data,
  onAction,
}: {
  data: Inventory;
  onAction?: (kind: Action, row: InventoryRow) => void;
}) {
  const { app, can } = useWorkspace();
  const scale = Math.max(data.scale, 1) * 1.05;
  const name = (row: InventoryRow) => {
    const title = row.variant ? `${row.product}, ${row.variant}` : row.product;
    return can('products:read') ? (
      <Link to={`${app}/products/${row.productId}`} className="font-semibold hover:underline">
        {title}
      </Link>
    ) : (
      <span className="font-semibold">{title}</span>
    );
  };
  return (
    <>
      <table className="grid-table hidden sm:table">
        <thead>
          <tr>
            <th scope="col">Product</th>
            <th scope="col" className="max-md:hidden">
              Location
            </th>
            <th scope="col" className="w-40 max-lg:hidden min-[1380px]:w-64">
              Stock line
            </th>
            <th scope="col" className="num">
              On hand
            </th>
            <th scope="col" className="num">
              Reserved
            </th>
            <th scope="col" className="num">
              Available
            </th>
            <th scope="col" className="num max-lg:hidden">
              Reorder at
            </th>
            <th scope="col">Status</th>
            {onAction && (
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {data.items.map((row) => (
            <tr key={row.id} className="[&>*]:py-2">
              <th scope="row" className="min-w-48 font-normal">
                <span className="flex items-center gap-3">
                  <ProductMark category={row.category} image={row.image} />
                  <span>
                    {name(row)}
                    <span className="block text-[12.5px] text-muted">
                      {row.sku}
                      <span className="md:hidden">, {row.location.name}</span>
                    </span>
                  </span>
                </span>
              </th>
              <td className="whitespace-nowrap text-muted max-md:hidden">{row.location.name}</td>
              <td className="max-lg:hidden">
                <StockLine item={row} scale={scale} />
              </td>
              <td className="num">{count(row.onHand)}</td>
              <td className="num">{count(row.reserved)}</td>
              <td className="num font-semibold">{count(row.available)}</td>
              <td className="num text-muted max-lg:hidden">{count(row.reorderPoint)}</td>
              <td>
                <StockTag state={row.state} />
              </td>
              {onAction && (
                <td>
                  <RowMenu row={row} onAction={onAction} />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="sm:hidden">
        {data.items.map((row) => (
          <li key={row.id} className="border-b border-line px-4 py-3 last:border-0">
            <div className="flex items-start gap-3">
              <ProductMark category={row.category} image={row.image} />
              <div className="min-w-0 flex-1">
                {name(row)}
                <p className="text-[13px] text-muted">
                  {row.sku}, {row.location.name}
                </p>
              </div>
              {onAction && (
                <div className="-my-1 -mr-3">
                  <RowMenu row={row} onAction={onAction} />
                </div>
              )}
            </div>
            <div className="mt-2">
              <StockLine item={row} scale={scale} />
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-3 text-[13px] text-muted tabular-nums">
              <p>
                <span className="font-semibold text-ink">{count(row.available)} available</span>,{' '}
                {count(row.reserved)} reserved, reorder at {count(row.reorderPoint)}
              </p>
              <StockTag state={row.state} />
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
