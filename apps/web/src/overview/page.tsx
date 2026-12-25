import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChartLine, Table } from 'lucide-react';
import { useState } from 'react';
import { Link, useOutletContext } from 'react-router';
import type {
  Attention,
  AttentionItem,
  Channels,
  LowStock,
  Series,
  Summary,
} from '@axis/contracts';
import { get } from '../api';
import { dateTime, dayRange } from '../format';
import type { ShellContext } from '../shell/shell';
import { Panel } from '../ui/panel';
import { Load } from '../ui/load';
import { withFilters } from '../sales/links';
import { StorePicker } from '../ui/filters';
import { Empty, Loading, Skeleton, SkeletonRows } from '../ui/states';
import { TrendLegend } from '../ui/trend-chart';
import { useFilters } from './filters';
import { Kpis, KpisSkeleton } from './kpis';
import { PeriodPicker } from '../ui/period-picker';
import { RecentOrders } from './recent-orders';
import { SalesChart, SalesTable } from './sales-chart';
import { AttentionList, ChannelBars, LowStockList } from './side-panels';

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
            {workspace.permissions.includes('orders:read') && (
              <>
                You can work from{' '}
                <Link className="font-medium text-brand-strong underline" to="../orders">
                  orders
                </Link>
                .{' '}
              </>
            )}
            Ask the workspace owner if you need sales figures.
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

  const seesStock = workspace.permissions.includes('inventory:read');
  const linkFor = (kind: AttentionItem['kind']) => {
    const to = (page: string, filter: string) => `../${page}?store=${store.slug}&${filter}`;
    if (kind === 'stock_out' && seesStock) return to('inventory', 'state=out');
    if (kind === 'stock_low' && seesStock) return to('inventory', 'state=low');
    if (kind === 'orders_late' && seesOrders) return to('orders', 'queue=late');
    if (kind === 'payment_pending' && seesOrders) return to('orders', 'queue=unpaid');
    if (kind === 'sync_stale' && workspace.permissions.includes('integrations:read')) {
      return `../integrations?store=${store.slug}`;
    }
    return null;
  };

  const seesReports = workspace.permissions.includes('reports:read');
  const salesLink = (channel?: string) => withFilters('../sales', { ...period, channel });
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
            <ChannelBars data={data} linkFor={seesReports ? salesLink : null} />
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
    <Panel
      title="Low stock"
      aside={
        seesStock && (
          <Link
            to={`../inventory?store=${store.slug}`}
            className="link inline-flex items-center text-[13px] max-sm:min-h-11"
          >
            View inventory
          </Link>
        )
      }
    >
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
        {(data) => (
          <Kpis
            summary={data}
            timezone={store.timezone}
            orders={
              seesOrders
                ? {
                    counted: withFilters('../orders', { ...period, status: 'sales' }),
                    open: `../orders?store=${store.slug}&queue=open`,
                  }
                : null
            }
          />
        )}
      </Load>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.86fr)_minmax(0,1fr)]">
        <Panel
          title="Sales over time"
          aside={
            <>
              {seesReports && (
                <Link
                  to={salesLink()}
                  className="link inline-flex items-center text-[13px] max-sm:min-h-11"
                >
                  View sales
                </Link>
              )}
              {series.data && (
                <div className="max-sm:order-last max-sm:w-full">
                  <TrendLegend
                    now={dayRange(
                      series.data.current[0]?.day ?? from,
                      series.data.current.at(-1)?.day ?? to,
                      false,
                    )}
                    before={
                      series.data.comparison.coverage === 'complete'
                        ? dayRange(
                            series.data.previous[0]?.day ?? from,
                            series.data.previous.at(-1)?.day ?? to,
                            false,
                          )
                        : null
                    }
                  />
                </div>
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
                <AttentionList attention={data} linkFor={linkFor} />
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
