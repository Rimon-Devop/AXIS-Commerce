import { keepPreviousData, useQuery, type UseQueryResult } from '@tanstack/react-query';
import { ChartLine, ChevronDown, Store as StoreIcon, Table } from 'lucide-react';
import { useRef, useState, type ReactNode, type RefObject } from 'react';
import { useOutletContext } from 'react-router';
import type {
  Attention,
  AttentionItem,
  Channels,
  LowStock,
  Series,
  Store,
  Summary,
} from '@axis/contracts';
import { get } from '../api';
import { dateTime, dayRange } from '../format';
import type { ShellContext } from '../shell/shell';
import { Panel } from '../ui/panel';
import { Empty, Failed, Loading, Skeleton, SkeletonRows } from '../ui/states';
import { useFilters, type Queue } from './filters';
import { Kpis, KpisSkeleton } from './kpis';
import { PeriodPicker } from './period-picker';
import { RecentOrders } from './recent-orders';
import { SalesChart, SalesTable } from './sales-chart';
import { AttentionList, ChannelBars, LowStockList } from './side-panels';

/** Loading, failed, refreshing and ready states for one part of the page. */
function Load<T>(props: {
  query: UseQueryResult<T>;
  what: string;
  skeleton: ReactNode;
  children: (data: T) => ReactNode;
}) {
  const { query, what, skeleton, children } = props;
  if (query.isPending) return skeleton;
  if (query.data === undefined) {
    return (
      <Failed
        error={query.error ?? new Error('Try again.')}
        retry={() => void query.refetch()}
        what={what}
      />
    );
  }
  return (
    <div
      className={`eases flex flex-1 flex-col ${query.isPlaceholderData ? 'opacity-50' : ''}`}
      aria-busy={query.isPlaceholderData}
    >
      {children(query.data)}
    </div>
  );
}

function StorePicker({
  stores,
  value,
  onChange,
}: {
  stores: Store[];
  value: string;
  onChange: (slug: string) => void;
}) {
  return (
    <div className="relative max-sm:flex-1">
      <StoreIcon
        size={15}
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
      />
      <select
        aria-label="Store"
        className="control w-full appearance-none pr-8 pl-8.5 text-ellipsis"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {stores.map((store) => (
          <option key={store.slug} value={store.slug}>
            {store.name}
          </option>
        ))}
      </select>
      <ChevronDown
        size={15}
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2"
      />
    </div>
  );
}

function reveal(target: RefObject<HTMLElement | null>) {
  target.current?.focus({ preventScroll: true });
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  target.current?.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
}

export default function Overview() {
  const { workspace } = useOutletContext<ShellContext>();
  const { filters, update } = useFilters(workspace);
  const allowed = workspace.permissions.includes('overview:read');
  const title = <title>{`Overview · ${workspace.name} · AXIS`}</title>;
  if (!allowed) {
    return (
      <>
        {title}
        <h1 className="text-[23px] sm:text-[26px]">Overview</h1>
        <div className="mt-5 max-w-xl rounded-panel border border-line bg-panel">
          <Empty title="Your role does not include the overview">
            Support agents work from orders and customers, which arrive in later phases. Ask the
            workspace owner if you need sales figures.
          </Empty>
        </div>
      </>
    );
  }
  if (!filters) {
    return (
      <>
        {title}
        <h1 className="text-[23px] sm:text-[26px]">Overview</h1>
        <Empty title="No stores yet">Figures appear once this workspace has a store.</Empty>
      </>
    );
  }
  return (
    <>
      {title}
      <Dashboard key={workspace.slug} filters={filters} update={update} />
    </>
  );
}

type FilterState = NonNullable<ReturnType<typeof useFilters>['filters']>;

function Dashboard({
  filters,
  update,
}: {
  filters: FilterState;
  update: ReturnType<typeof useFilters>['update'];
}) {
  const { workspace } = useOutletContext<ShellContext>();
  const { store, from, to, queue } = filters;
  const [asTable, setAsTable] = useState(false);
  const ordersPanel = useRef<HTMLElement>(null);
  const stockPanel = useRef<HTMLElement>(null);
  const seesOrders = workspace.permissions.includes('orders:read');

  const useDashboard = <T,>(path: string, params: Record<string, string>) =>
    useQuery({
      queryKey: ['dashboard', workspace.slug, path, params],
      queryFn: () => get<T>(`/workspaces/${workspace.slug}/dashboard/${path}`, params),
      placeholderData: keepPreviousData,
    });
  const period = { store: store.slug, from, to };
  const summary = useDashboard<Summary>('summary', period);
  const series = useDashboard<Series>('series', period);
  const channels = useDashboard<Channels>('channels', period);
  const attention = useDashboard<Attention>('attention', { store: store.slug });
  const stock = useDashboard<LowStock>('low-stock', { store: store.slug });

  const queries = [summary, series, channels, attention, stock];
  const outdated = queries.filter((query) => query.isError && query.data !== undefined);

  const showQueue = (value: Queue) => () => {
    update({ queue: value });
    reveal(ordersPanel);
  };
  const actionFor = (kind: AttentionItem['kind']) => {
    if (kind === 'stock_out' || kind === 'stock_low') return () => reveal(stockPanel);
    if (kind === 'orders_late' && seesOrders) return showQueue('late');
    if (kind === 'payment_pending' && seesOrders) return showQueue('unpaid');
    return null;
  };

  const others = workspace.stores.filter((item) => item.currency !== store.currency);
  const channelPanel = (
    <Panel title="Sales by channel">
      <Load
        query={channels}
        what="channels"
        skeleton={<SkeletonRows label="Loading channels" rows={3} />}
      >
        {(data) =>
          data.channels.length ? (
            <ChannelBars data={data} />
          ) : (
            <Empty title="No sales in these dates">
              Choose a longer period to compare channels.
            </Empty>
          )
        }
      </Load>
      {others.length > 0 && (
        <p className="px-4 pb-4 text-[12.5px] text-muted sm:px-5">
          {others.map((item) => item.name).join(', ')} reports in {others[0]?.currency} and is not
          added here.
        </p>
      )}
    </Panel>
  );
  const stockPanelView = (
    <Panel title="Low stock" panelRef={stockPanel}>
      <Load query={stock} what="stock" skeleton={<SkeletonRows label="Loading stock" rows={4} />}>
        {(data) =>
          data.items.length ? (
            <LowStockList stock={data} />
          ) : (
            <Empty title="Stock is healthy">Nothing is at or below its reorder point.</Empty>
          )
        }
      </Load>
    </Panel>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
        <div className="mr-auto">
          <h1 className="text-[23px] leading-tight sm:text-[26px]">Overview</h1>
          <p className="mt-1 text-muted">
            {store.currency}, {store.timezone.replaceAll('_', ' ')} time.{' '}
            {workspace.demo && `Demo clock: ${dateTime(workspace.now, store.timezone)}.`}
          </p>
        </div>
        <div className="flex gap-2 max-sm:w-full">
          <StorePicker
            stores={workspace.stores}
            value={store.slug}
            onChange={(slug) => update({ store: slug })}
          />
          <PeriodPicker
            from={from}
            to={to}
            today={store.today}
            onChange={(start, end) => update({ from: start, to: end })}
          />
        </div>
      </div>

      {outdated.length > 0 && (
        <p
          role="status"
          className="flex flex-wrap items-center gap-3 rounded-control bg-caution-tint px-4 py-2.5 text-caution"
        >
          Some figures could not be refreshed and may be out of date.
          <button
            type="button"
            className="font-semibold underline"
            onClick={() => outdated.forEach((query) => void query.refetch())}
          >
            Refresh now
          </button>
        </p>
      )}

      <Load query={summary} what="the figures" skeleton={<KpisSkeleton />}>
        {(data) => <Kpis summary={data} timezone={store.timezone} />}
      </Load>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.86fr)_minmax(0,1fr)]">
        <Panel
          title="Sales over time"
          aside={
            <>
              {series.data && (
                <p className="flex gap-4 text-[13px] text-muted max-sm:order-last max-sm:w-full">
                  <span>
                    <i className="mr-1.5 inline-block h-0.5 w-4 bg-series align-middle" />
                    {dayRange(
                      series.data.current[0]?.day ?? from,
                      series.data.current.at(-1)?.day ?? to,
                      false,
                    )}
                  </span>
                  <span>
                    <i className="mr-1.5 inline-block h-0.5 w-4 bg-series-prior align-middle" />
                    {dayRange(
                      series.data.previous[0]?.day ?? from,
                      series.data.previous.at(-1)?.day ?? to,
                      false,
                    )}
                  </span>
                </p>
              )}
              <button
                type="button"
                className="control control-small"
                aria-pressed={asTable}
                onClick={() => setAsTable(!asTable)}
              >
                {asTable ? <ChartLine size={15} aria-hidden /> : <Table size={15} aria-hidden />}
                {asTable ? 'Show chart' : 'Show table'}
              </button>
            </>
          }
        >
          <Load
            query={series}
            what="the sales trend"
            skeleton={
              <Loading label="Loading sales trend">
                <Skeleton className="mx-5 mb-5 h-[290px]" />
              </Loading>
            }
          >
            {(data) =>
              [...data.current, ...data.previous].every((point) => point.orderCount === 0) ? (
                <Empty title="No sales in these dates">
                  There are no orders here or in the period before. Choose other dates.
                </Empty>
              ) : asTable ? (
                <SalesTable series={data} />
              ) : (
                <SalesChart series={data} issues={attention.data?.items ?? []} />
              )
            }
          </Load>
        </Panel>

        <Panel
          title="Needs attention"
          aside={<span className="text-[12.5px] text-muted">Most urgent first</span>}
        >
          <Load
            query={attention}
            what="open issues"
            skeleton={<SkeletonRows label="Loading issues" />}
          >
            {(data) =>
              data.items.length ? (
                <AttentionList attention={data} actionFor={actionFor} />
              ) : (
                <Empty title="Nothing needs attention">
                  Stock, orders, payments and syncs are all in order.
                </Empty>
              )
            }
          </Load>
        </Panel>
      </div>

      {seesOrders ? (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.86fr)_minmax(0,1fr)]">
          <RecentOrders
            workspaceSlug={workspace.slug}
            store={store}
            queue={queue}
            onQueue={(value) => update({ queue: value })}
            panelRef={ordersPanel}
          />
          <div className="grid gap-4">
            {channelPanel}
            {stockPanelView}
          </div>
        </div>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {channelPanel}
          {stockPanelView}
        </div>
      )}
    </div>
  );
}
