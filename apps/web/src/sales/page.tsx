import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowDownWideNarrow, ChartLine, Radio, Table, Table2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import type {
  SalesChannels,
  SalesProducts,
  SalesSummary,
  SalesTrend,
  Store,
} from '@axis/contracts';
import { get } from '../api';
import { dateTime, dayRange, plural } from '../format';
import { readFilters } from '../overview/filters';
import { oneOf, Select, StorePicker, useParamsState } from '../ui/filters';
import { Load } from '../ui/load';
import { NoAccess, PageHeader, useWorkspace } from '../ui/page';
import { Panel } from '../ui/panel';
import { PeriodPicker } from '../ui/period-picker';
import { Empty, Loading, Skeleton, SkeletonRows } from '../ui/states';
import { TrendLegend } from '../ui/trend-chart';
import { ChannelList } from './channels';
import { withFilters } from './links';
import { ProductRanking } from './products';
import { OrderTotals, Statement, StatementSkeleton } from './statement';
import { MEASURES, SalesTrendChart, SalesTrendTable } from './trend';

const SORTS = [
  { value: 'net', label: 'Highest net sales' },
  { value: 'units', label: 'Most units' },
  { value: 'orders', label: 'Most orders' },
  { value: 'name', label: 'Name' },
] as const;
const TOP = 10;

export default function SalesPage() {
  const { workspace, can } = useWorkspace();
  const { params } = useParamsState();
  const filters = readFilters(params, workspace.stores);
  if (!can('reports:read')) return <NoAccess title="Sales" what="sales figures" />;
  if (!filters) {
    return <Empty title="No stores yet">Sales appear once this workspace has a store.</Empty>;
  }
  const { store, from, to } = filters;
  return <Sales key={store.slug} store={store} from={from} to={to} />;
}

function Sales({ store, from, to }: { store: Store; from: string; to: string }) {
  const { workspace, api, app, can } = useWorkspace();
  const { get: param, update } = useParamsState();
  const [asTable, setAsTable] = useState(false);
  const measure =
    oneOf(
      param('measure'),
      MEASURES.map((item) => item.value),
    ) ?? 'net';
  const group = param('group') === 'week' ? 'week' : 'day';
  const sort =
    oneOf(
      param('sort'),
      SORTS.map((item) => item.value),
    ) ?? 'net';

  const useSales = <T,>(path: string, query: Record<string, string | undefined>) =>
    useQuery({
      queryKey: ['sales', workspace.slug, path, query],
      queryFn: () => get<T>(`${api}/sales/${path}`, query),
      placeholderData: keepPreviousData,
    });
  const period = { store: store.slug, from, to };
  // Always every channel, so one can be compared with the rest.
  const channels = useSales<SalesChannels>('channels', period);
  const known = channels.data?.channels.find((item) => item.id === param('channel'));
  const channel = channels.data ? known?.id : param('channel');
  const scope = { ...period, channel };
  const summary = useSales<SalesSummary>('summary', scope);
  const trend = useSales<SalesTrend>('trend', { ...scope, group });
  const products = useSales<SalesProducts>('products', { ...scope, sort, limit: String(TOP) });

  const orders = can('orders:read')
    ? (filters: Record<string, string>) => withFilters(`${app}/orders`, { ...scope, ...filters })
    : null;
  const only = known ? ` through ${known.name}` : '';

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        title="Sales"
        detail={
          <>
            {store.currency}, {store.timezone.replaceAll('_', ' ')} time.{' '}
            {workspace.demo && `Demo clock: ${dateTime(workspace.now, store.timezone)}.`}
          </>
        }
      >
        <StorePicker
          className="max-sm:min-w-[40%] max-sm:flex-1"
          stores={workspace.stores}
          value={store.slug}
          onChange={(slug) => update({ store: slug, channel: undefined })}
        />
        <Select
          label="Channel"
          icon={Radio}
          className="max-sm:min-w-[40%] max-sm:flex-1"
          set={!!channel}
          value={channel ?? ''}
          options={[
            { value: '', label: 'All channels' },
            ...(channels.data?.channels ?? []).map((item) => ({
              value: item.id,
              label: item.name,
            })),
          ]}
          onChange={(value) => update({ channel: value })}
        />
        <PeriodPicker
          from={from}
          to={to}
          today={store.today}
          onChange={(start, end) => update({ from: start, to: end })}
        />
        <Link
          to={withFilters(`${app}/reports`, { type: 'products', ...scope })}
          className="control max-sm:flex-1"
        >
          <Table2 size={15} aria-hidden />
          Open as report
        </Link>
      </PageHeader>

      <Load query={summary} what="the figures" skeleton={<StatementSkeleton />}>
        {(data) => <Statement summary={data} orders={orders && orders({ status: 'sales' })} />}
      </Load>

      <Panel
        title={`Trend${only}`}
        aside={
          <>
            <div role="group" aria-label="Figure" className="flex gap-4 max-sm:w-full">
              {MEASURES.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  className="tab"
                  aria-pressed={measure === value}
                  onClick={() => update({ measure: value === 'net' ? undefined : value })}
                >
                  {label}
                </button>
              ))}
            </div>
            <div role="group" aria-label="Steps" className="flex">
              {(['day', 'week'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={group === value}
                  onClick={() => update({ group: value === 'day' ? undefined : value })}
                  className="control control-small first:rounded-r-none last:-ml-px last:rounded-l-none aria-pressed:z-1 aria-pressed:border-brand aria-pressed:bg-brand-tint aria-pressed:text-brand-strong"
                >
                  {value === 'day' ? 'Days' : 'Weeks'}
                </button>
              ))}
            </div>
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
          query={trend}
          what="the trend"
          skeleton={
            <Loading label="Loading trend">
              <Skeleton className="mx-5 mb-5 h-[242px] sm:h-[332px]" />
            </Loading>
          }
        >
          {(data) => {
            if ([...data.current, ...data.previous].every((point) => !point.orderCount)) {
              return (
                <Empty title="No sales in these dates">
                  There are no orders here or in the period before. Choose other dates.
                </Empty>
              );
            }
            if (asTable) {
              return (
                <SalesTrendTable
                  trend={data}
                  group={group}
                  orders={
                    orders && ((days) => orders({ from: days.from, to: days.to, status: 'sales' }))
                  }
                />
              );
            }
            const span = (points: SalesTrend['current']) =>
              dayRange(points[0]?.from ?? from, points.at(-1)?.to ?? to, false);
            return (
              <>
                <div className="px-4 pb-1 sm:px-5">
                  <TrendLegend
                    now={span(data.current)}
                    before={data.comparison.coverage === 'complete' ? span(data.previous) : null}
                  />
                </div>
                <SalesTrendChart trend={data} measure={measure} group={group} />
              </>
            );
          }}
        </Load>
      </Panel>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.86fr)_minmax(0,1fr)]">
        <Panel
          title={`Products sold${only}`}
          aside={
            <Select
              label="Sort products by"
              icon={ArrowDownWideNarrow}
              value={sort}
              options={SORTS}
              onChange={(value) => update({ sort: value === 'net' ? undefined : value })}
            />
          }
        >
          <Load
            query={products}
            what="products"
            skeleton={<SkeletonRows label="Loading products" rows={8} />}
          >
            {(data) =>
              data.items.length ? (
                <>
                  <ProductRanking
                    data={data}
                    orders={orders && ((sku) => orders({ q: sku, status: 'sales' }))}
                  />
                  <p className="flex flex-wrap items-center justify-between gap-x-4 border-t border-line px-4 py-3 text-muted sm:px-5">
                    <span>
                      {data.items.length} of {plural(data.total, 'variant')} sold
                    </span>
                    <Link
                      to={withFilters(`${app}/reports`, { type: 'products', ...scope })}
                      className="link inline-flex items-center max-sm:min-h-11"
                    >
                      All products in Reports
                    </Link>
                  </p>
                </>
              ) : (
                <Empty title="No sales in these dates">
                  Products appear here once they are part of an order.
                </Empty>
              )
            }
          </Load>
        </Panel>

        <div className="grid gap-4">
          <Panel
            title="Channels"
            aside={
              known ? (
                <button
                  type="button"
                  className="link max-sm:min-h-11"
                  onClick={() => update({ channel: undefined })}
                >
                  Show all channels
                </button>
              ) : (
                <span className="text-[12.5px] text-muted">Choose one to narrow the page</span>
              )
            }
          >
            <Load
              query={channels}
              what="channels"
              skeleton={<SkeletonRows label="Loading channels" rows={3} />}
            >
              {(data) => (
                <ChannelList
                  data={data}
                  selected={channel}
                  onSelect={(id) => update({ channel: id })}
                />
              )}
            </Load>
          </Panel>
          <Panel title="What customers pay">
            <Load
              query={summary}
              what="order totals"
              skeleton={<SkeletonRows label="Loading order totals" rows={4} />}
            >
              {(data) => <OrderTotals summary={data} orders={orders} />}
            </Load>
          </Panel>
        </div>
      </div>
    </div>
  );
}
