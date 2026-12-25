import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus, Shapes, Store } from 'lucide-react';
import { Link } from 'react-router';
import type { Products, Store as StoreInfo } from '@axis/contracts';
import { get } from '../api';
import { count, money, plural } from '../format';
import {
  FilterBar,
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
import { ProductMark } from '../ui/product-mark';
import { Empty, SkeletonRows } from '../ui/states';

type Row = Products['items'][number];
const price = (row: Row) => {
  if (row.minPriceMinor === null || row.maxPriceMinor === null) return 'No active variant';
  const low = money(row.minPriceMinor, row.currency);
  return row.minPriceMinor === row.maxPriceMinor
    ? low
    : `${low} – ${money(row.maxPriceMinor, row.currency)}`;
};

export default function ProductsPage() {
  const { workspace, can } = useWorkspace();
  const { get: param } = useParamsState();
  const store = pickStore(workspace, param('store'));
  if (!can('products:read')) return <NoAccess title="Products" what="products" />;
  if (!store) {
    return <Empty title="No stores yet">Products appear once this workspace has a store.</Empty>;
  }
  return <ProductList key={store.slug} store={store} />;
}

function ProductList({ store }: { store: StoreInfo }) {
  const { workspace, api, app, can } = useWorkspace();
  const { get: param, update } = useParamsState();
  const archived = param('status') === 'archived';
  const category = param('category')?.slice(0, 40);
  const q = param('q')?.slice(0, 60);
  const page = readPage(param('page'));
  const query = {
    store: store.slug,
    q,
    category,
    status: archived ? 'archived' : 'active',
    page: String(page),
    limit: String(PAGE_SIZE),
  };
  const products = useQuery({
    queryKey: ['products', workspace.slug, query],
    queryFn: () => get<Products>(`${api}/products`, query),
    placeholderData: keepPreviousData,
  });
  const canAdd = can('products:write') && store.type === 'native';

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        title="Products"
        detail={
          store.type === 'imported'
            ? `Imported from ${store.name}. Products are read-only here.`
            : `Prices in ${store.currency}.`
        }
      >
        <StorePicker
          stores={workspace.stores}
          value={store.slug}
          onChange={(slug) => update({ store: slug, category: undefined })}
        />
        {store.shop && (
          <Link to={`/shop/${store.slug}`} className="control max-sm:flex-1">
            <Store size={15} aria-hidden />
            View shop
          </Link>
        )}
        {canAdd && (
          <Link
            to={`${app}/products/new?store=${store.slug}`}
            className="control control-primary max-sm:flex-1"
          >
            <Plus size={16} aria-hidden />
            New product
          </Link>
        )}
      </PageHeader>

      <div role="group" aria-label="Status" className="flex gap-5 border-b border-rule">
        {[false, true].map((value) => (
          <button
            key={String(value)}
            type="button"
            className="tab -mb-px"
            aria-pressed={archived === value}
            onClick={() => update({ status: value ? 'archived' : undefined })}
          >
            {value ? 'Archived' : 'Active'}
          </button>
        ))}
      </div>

      <section aria-label="Product list" className="rounded-panel border border-line bg-panel">
        <FilterBar
          search={
            <SearchBox
              label="Product or SKU"
              value={q ?? ''}
              onChange={(value) => update({ q: value })}
            />
          }
          active={category ? 1 : 0}
          onClear={() => update({ category: undefined })}
        >
          <Select
            label="Category"
            icon={Shapes}
            set={!!category}
            value={category ?? ''}
            options={[
              { value: '', label: 'Any category' },
              ...(products.data?.categories ?? (category ? [category] : [])).map((name) => ({
                value: name,
                label: name,
              })),
            ]}
            onChange={(value) => update({ category: value })}
          />
        </FilterBar>
        <Load
          query={products}
          what="products"
          skeleton={<SkeletonRows label="Loading products" rows={8} />}
        >
          {(data) =>
            data.items.length ? (
              <>
                <Rows rows={data.items} />
                <Pager
                  page={page}
                  total={data.total}
                  noun="products"
                  onPage={(next) => update({ page: next > 1 ? String(next) : undefined })}
                />
              </>
            ) : q || category || page > 1 ? (
              <Empty title="No products match">
                <button
                  type="button"
                  className="link"
                  onClick={() => update({ q: undefined, category: undefined })}
                >
                  Clear search and filters
                </button>
              </Empty>
            ) : archived ? (
              <Empty title="Nothing is archived">
                Archived products leave the shop but keep their orders and stock history.
              </Empty>
            ) : (
              <Empty title="No products yet">
                {canAdd ? 'Add your first product to start selling.' : 'Products appear here.'}
              </Empty>
            )
          }
        </Load>
      </section>
    </div>
  );
}

function Rows({ rows }: { rows: Row[] }) {
  const { app } = useWorkspace();
  const link = 'font-semibold text-brand-strong after:absolute after:inset-0';
  return (
    <>
      <table className="grid-table hidden sm:table">
        <thead>
          <tr>
            <th scope="col">Product</th>
            <th scope="col">Category</th>
            <th scope="col" className="num">
              Variants
            </th>
            <th scope="col" className="num">
              Price
            </th>
            <th scope="col" className="num">
              Available
            </th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map((row) => (
            <tr key={row.id} className="relative hover:bg-canvas/70 [&>*]:py-2">
              <th scope="row">
                <span className="flex items-center gap-3">
                  <ProductMark category={row.category} image={row.image} />
                  <Link to={`${app}/products/${row.id}`} className={link}>
                    {row.title}
                  </Link>
                </span>
              </th>
              <td className="text-muted">{row.category}</td>
              <td className="num">{count(row.variants)}</td>
              <td className="num whitespace-nowrap">{price(row)}</td>
              <td className={`num ${row.available ? '' : 'font-semibold text-negative'}`}>
                {count(row.available)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="sm:hidden">
        {rows.map((row) => (
          <li
            key={row.id}
            className="relative flex items-center gap-3 border-b border-line px-4 py-3 last:border-0"
          >
            <ProductMark category={row.category} image={row.image} />
            <div className="min-w-0 flex-1">
              <p className="flex justify-between gap-3">
                <Link to={`${app}/products/${row.id}`} className={link}>
                  {row.title}
                </Link>
                <span className="whitespace-nowrap tabular-nums">{price(row)}</span>
              </p>
              <p className="flex justify-between gap-3 text-[13px] text-muted">
                <span>
                  {row.category}, {plural(row.variants, 'variant')}
                </span>
                <span>{count(row.available)} available</span>
              </p>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
