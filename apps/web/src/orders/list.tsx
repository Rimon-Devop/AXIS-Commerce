import { useInfiniteQuery, useQuery, keepPreviousData } from '@tanstack/react-query';
import { CreditCard, ListFilter, Package, Plus, Radio } from 'lucide-react';
import { Link } from 'react-router';
import { countDays, isDayKey } from '@axis/commerce-domain';
import type { OrderQueues, Orders, Store } from '@axis/contracts';
import { get } from '../api';
import { count, dayRange } from '../format';
import {
  FilterBar,
  oneOf,
  pickStore,
  SearchBox,
  Select,
  StorePicker,
  useParamsState,
} from '../ui/filters';
import { Load } from '../ui/load';
import { NoAccess, PageHeader, useWorkspace } from '../ui/page';
import { PeriodPicker } from '../ui/period-picker';
import { Empty, SkeletonRows } from '../ui/states';
import { EMPTY } from './empty';
import { OrderRows } from './order-table';

const QUEUES = [
  ['all', 'All orders'],
  ['open', 'Open fulfillment'],
  ['ready', 'Ready to send'],
  ['late', 'Waiting over 48 hours'],
  ['unpaid', 'Awaiting payment'],
  ['draft', 'Drafts'],
] as const;
const STATUSES = [
  { value: '', label: 'Any status' },
  { value: 'sales', label: 'Counted as sales' },
  { value: 'draft', label: 'Draft' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
] as const;
const PAYMENTS = [
  { value: '', label: 'Any payment' },
  { value: 'unpaid', label: 'Unpaid' },
  { value: 'simulatedPaid', label: 'Paid' },
  { value: 'simulatedPartRefund', label: 'Part refunded' },
  { value: 'simulatedRefunded', label: 'Refunded' },
  { value: 'voided', label: 'Voided' },
] as const;
const FULFILLMENTS = [
  { value: '', label: 'Any fulfillment' },
  { value: 'unfulfilled', label: 'Unfulfilled' },
  { value: 'partiallyFulfilled', label: 'Part fulfilled' },
  { value: 'fulfilled', label: 'Fulfilled' },
] as const;

export default function OrdersPage() {
  const { workspace, can } = useWorkspace();
  const { get: param } = useParamsState();
  const store = pickStore(workspace, param('store'));
  if (!can('orders:read')) return <NoAccess title="Orders" what="orders" />;
  if (!store) {
    return <Empty title="No stores yet">Orders appear once this workspace has a store.</Empty>;
  }
  return <OrderList key={store.slug} store={store} />;
}

function OrderList({ store }: { store: Store }) {
  const { workspace, api, app, can } = useWorkspace();
  const { get: param, update } = useParamsState();
  const names = QUEUES.map(([value]) => value);
  const queue = oneOf(param('queue'), names) ?? 'all';
  const status = oneOf(
    param('status'),
    STATUSES.map((o) => o.value),
  );
  const payment = oneOf(
    param('payment'),
    PAYMENTS.map((o) => o.value),
  );
  const fulfillment = oneOf(
    param('fulfillment'),
    FULFILLMENTS.map((o) => o.value),
  );
  const [from, to] = [param('from') ?? '', param('to') ?? ''];
  const dated =
    isDayKey(from) && isDayKey(to) && countDays(from, to) >= 1 && countDays(from, to) <= 366;

  const queues = useQuery({
    queryKey: ['order-queues', workspace.slug, store.slug],
    queryFn: () => get<OrderQueues>(`${api}/orders/queues`, { store: store.slug }),
  });
  const channels = queues.data?.channels ?? [];
  const channel = channels.find((item) => item.id === param('channel'))?.id;
  const filters = {
    q: param('q')?.slice(0, 60),
    channel: channel ?? (queues.data ? undefined : param('channel')),
    status,
    payment,
    fulfillment,
    from: dated ? from : undefined,
    to: dated ? to : undefined,
  };
  const query = {
    store: store.slug,
    queue: queue === 'all' ? undefined : queue,
    ...filters,
  };
  const orders = useInfiniteQuery({
    queryKey: ['orders', workspace.slug, query],
    queryFn: ({ pageParam }) => get<Orders>(`${api}/orders`, { ...query, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });
  const { q, ...choices } = filters;
  const active = [choices.channel, status, payment, fulfillment, dated].filter(Boolean).length;
  const clear = (also: { q?: undefined } = {}) =>
    update({
      ...also,
      channel: undefined,
      status: undefined,
      payment: undefined,
      fulfillment: undefined,
      from: undefined,
      to: undefined,
    });

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        title="Orders"
        detail={
          store.type === 'imported'
            ? `Imported from ${store.name}. Orders are read-only here.`
            : `${store.currency}, times in ${store.timezone.replaceAll('_', ' ')}.`
        }
      >
        <StorePicker
          stores={workspace.stores}
          value={store.slug}
          onChange={(slug) => update({ store: slug, channel: undefined })}
        />
        {can('orders:write') && store.type === 'native' && (
          <Link
            to={`${app}/orders/new?store=${store.slug}`}
            className="control control-primary max-sm:flex-1"
          >
            <Plus size={16} aria-hidden />
            New order
          </Link>
        )}
      </PageHeader>

      <div
        role="group"
        aria-label="Queues"
        className="-mx-4 flex gap-1 overflow-x-auto border-b border-rule px-4 sm:mx-0 sm:grid sm:grid-cols-6 sm:overflow-visible sm:px-0"
      >
        {QUEUES.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={value === queue}
            onClick={() => update({ queue: value === 'all' ? undefined : value })}
            className="eases -mb-px flex shrink-0 flex-col items-start justify-end border-b-[3px] border-transparent px-2.5 pt-1.5 pb-2 text-left text-[13px] text-muted hover:text-ink aria-pressed:border-brand aria-pressed:font-medium aria-pressed:text-ink sm:px-1"
          >
            <span className="font-display text-xl font-bold text-ink tabular-nums sm:text-2xl">
              {queues.data ? count(queues.data[value]) : '–'}
            </span>
            <span className="whitespace-nowrap sm:whitespace-normal">{label}</span>
          </button>
        ))}
      </div>

      <section aria-label="Order list" className="rounded-panel border border-line bg-panel">
        <FilterBar
          search={
            <SearchBox
              label="Order, customer or SKU"
              value={q ?? ''}
              onChange={(value) => update({ q: value })}
            />
          }
          active={active}
          onClear={() => clear()}
        >
          <PeriodPicker
            optional
            from={filters.from}
            to={filters.to}
            today={store.today}
            onChange={(start, end) => update({ from: start, to: end })}
          />
          <Select
            label="Channel"
            icon={Radio}
            set={!!channel}
            value={channel ?? ''}
            options={[
              { value: '', label: 'Any channel' },
              ...channels.map((item) => ({ value: item.id, label: item.name })),
            ]}
            onChange={(value) => update({ channel: value })}
          />
          <Select
            label="Status"
            icon={ListFilter}
            set={!!status}
            value={status ?? ''}
            options={STATUSES}
            onChange={(value) => update({ status: value })}
          />
          <Select
            label="Payment"
            icon={CreditCard}
            set={!!payment}
            value={payment ?? ''}
            options={PAYMENTS}
            onChange={(value) => update({ payment: value })}
          />
          <Select
            label="Fulfillment"
            icon={Package}
            set={!!fulfillment}
            value={fulfillment ?? ''}
            options={FULFILLMENTS}
            onChange={(value) => update({ fulfillment: value })}
          />
        </FilterBar>
        <Load
          query={orders}
          what="orders"
          skeleton={<SkeletonRows label="Loading orders" rows={10} />}
        >
          {(data) => {
            const rows = data.pages.flatMap((page) => page.items);
            const total = data.pages[0]?.total ?? 0;
            if (!rows.length) {
              const narrowed = active > 0 || !!q;
              const [title, text] = EMPTY[queue];
              return narrowed ? (
                <Empty title="No orders match">
                  {q && `Nothing found for “${q}”`}
                  {q && dated && ', '}
                  {dated && `placed ${dayRange(from, to)}`}
                  {(q || dated) && '. '}
                  <button type="button" className="link" onClick={() => clear({ q: undefined })}>
                    Clear search and filters
                  </button>
                </Empty>
              ) : (
                <Empty title={title}>{text}</Empty>
              );
            }
            return (
              <>
                <OrderRows orders={rows} timezone={store.timezone} full />
                <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3 sm:px-5">
                  <p className="text-muted" aria-live="polite">
                    {count(rows.length)} of {count(total)} orders
                  </p>
                  {orders.hasNextPage && (
                    <button
                      type="button"
                      className="control control-small"
                      disabled={orders.isFetchingNextPage}
                      onClick={() => void orders.fetchNextPage()}
                    >
                      {orders.isFetchingNextPage ? 'Loading…' : 'Show older orders'}
                    </button>
                  )}
                </div>
              </>
            );
          }}
        </Load>
      </section>
    </div>
  );
}
