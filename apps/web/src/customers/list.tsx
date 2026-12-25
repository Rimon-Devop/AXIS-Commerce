import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowDownWideNarrow, Tag as TagIcon } from 'lucide-react';
import { Link } from 'react-router';
import type { CustomerRow, Customers, Store } from '@axis/contracts';
import { get } from '../api';
import { count, dateTime, money, plural } from '../format';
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
import { Empty, SkeletonRows } from '../ui/states';
import { TagList } from './tags';

const SEGMENTS = [
  ['all', 'All'],
  ['returning', 'Returning'],
  ['first', 'One order'],
  ['none', 'No sales'],
] as const;
const SORTS = [
  { value: 'recent', label: 'Latest order' },
  { value: 'value', label: 'Highest net sales' },
  { value: 'name', label: 'Name' },
] as const;

export default function CustomersPage() {
  const { workspace, can } = useWorkspace();
  const { get: param } = useParamsState();
  const store = pickStore(workspace, param('store'));
  if (!can('customers:read')) return <NoAccess title="Customers" what="customers" />;
  if (!store) {
    return <Empty title="No stores yet">Customers appear once this workspace has a store.</Empty>;
  }
  return <CustomerList key={store.slug} store={store} />;
}

function CustomerList({ store }: { store: Store }) {
  const { workspace, api } = useWorkspace();
  const { get: param, update } = useParamsState();
  const segment =
    oneOf(
      param('segment'),
      SEGMENTS.map(([value]) => value),
    ) ?? 'all';
  const sort =
    oneOf(
      param('sort'),
      SORTS.map((option) => option.value),
    ) ?? 'recent';
  const tag = param('tag')?.slice(0, 24);
  const q = param('q')?.slice(0, 60);
  const page = readPage(param('page'));
  const query = {
    store: store.slug,
    q,
    tag,
    sort,
    segment: segment === 'all' ? undefined : segment,
    page: String(page),
    limit: String(PAGE_SIZE),
  };
  const customers = useQuery({
    queryKey: ['customers', workspace.slug, query],
    queryFn: () => get<Customers>(`${api}/customers`, query),
    placeholderData: keepPreviousData,
  });

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        title="Customers"
        detail={`Net sales in ${store.currency}, without drafts and cancelled orders.`}
      >
        <StorePicker
          stores={workspace.stores}
          value={store.slug}
          onChange={(slug) => update({ store: slug, tag: undefined })}
        />
      </PageHeader>

      <div role="group" aria-label="Customer group" className="flex gap-5 border-b border-rule">
        {SEGMENTS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            className="tab -mb-px"
            aria-pressed={segment === value}
            onClick={() => update({ segment: value === 'all' ? undefined : value })}
          >
            {label}
          </button>
        ))}
      </div>

      <section aria-label="Customer list" className="rounded-panel border border-line bg-panel">
        <FilterBar
          search={
            <SearchBox
              label="Name, email or order"
              value={q ?? ''}
              onChange={(value) => update({ q: value })}
            />
          }
          active={tag ? 1 : 0}
          onClear={() => update({ tag: undefined })}
        >
          <Select
            label="Tag"
            icon={TagIcon}
            set={!!tag}
            value={tag ?? ''}
            options={[
              { value: '', label: 'Any tag' },
              ...(customers.data?.tags ?? (tag ? [tag] : [])).map((name) => ({
                value: name,
                label: name,
              })),
            ]}
            onChange={(value) => update({ tag: value })}
          />
          <Select
            label="Sort by"
            icon={ArrowDownWideNarrow}
            value={sort}
            options={SORTS}
            onChange={(value) => update({ sort: value === 'recent' ? undefined : value })}
          />
        </FilterBar>
        <Load
          query={customers}
          what="customers"
          skeleton={<SkeletonRows label="Loading customers" rows={8} />}
        >
          {(data) =>
            data.items.length ? (
              <>
                <Rows data={data} timezone={store.timezone} />
                <Pager
                  page={page}
                  total={data.total}
                  noun="customers"
                  onPage={(next) => update({ page: next > 1 ? String(next) : undefined })}
                />
              </>
            ) : q || tag || segment !== 'all' || page > 1 ? (
              <Empty title="No customers match">
                <button
                  type="button"
                  className="link"
                  onClick={() => update({ q: undefined, tag: undefined, segment: undefined })}
                >
                  Clear search and filters
                </button>
              </Empty>
            ) : (
              <Empty title="No customers yet">They appear with their first order.</Empty>
            )
          }
        </Load>
      </section>
    </div>
  );
}

function Rows({ data, timezone }: { data: Customers; timezone: string }) {
  const { app } = useWorkspace();
  const link = 'font-semibold text-brand-strong after:absolute after:inset-0';
  const last = (row: CustomerRow) => (row.lastOrderAt ? dateTime(row.lastOrderAt, timezone) : '–');
  return (
    <>
      <table className="grid-table hidden sm:table">
        <thead>
          <tr>
            <th scope="col">Customer</th>
            <th scope="col">Tags</th>
            <th scope="col">Latest order</th>
            <th scope="col" className="num">
              Orders
            </th>
            <th scope="col" className="num">
              Net sales
            </th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {data.items.map((row) => (
            <tr key={row.id} className="relative hover:bg-canvas/70">
              <th scope="row">
                <Link to={`${app}/customers/${row.id}`} className={link}>
                  {row.name}
                </Link>
              </th>
              <td>
                <TagList tags={row.tags} />
              </td>
              <td className="whitespace-nowrap text-muted">{last(row)}</td>
              <td className="num">{count(row.orderCount)}</td>
              <td className="num whitespace-nowrap">{money(row.netSalesMinor, data.currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="sm:hidden">
        {data.items.map((row) => (
          <li
            key={row.id}
            className="relative space-y-1 border-b border-line px-4 py-3 last:border-0"
          >
            <p className="flex justify-between gap-3">
              <Link to={`${app}/customers/${row.id}`} className={link}>
                {row.name}
              </Link>
              <span className="tabular-nums">{money(row.netSalesMinor, data.currency)}</span>
            </p>
            <p className="flex justify-between gap-3 text-[13px] text-muted">
              <span>{plural(row.orderCount, 'order')}</span>
              <span>{last(row)}</span>
            </p>
            <TagList tags={row.tags} />
          </li>
        ))}
      </ul>
    </>
  );
}
