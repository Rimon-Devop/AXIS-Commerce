import { MAX_EXPORT_ROWS } from '@axis/commerce-domain';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Banknote, Download, FileText, Radio } from 'lucide-react';
import { Link } from 'react-router';
import type { Exports, Report, ReportType, SalesChannels } from '@axis/contracts';
import { get } from '../api';
import { count, dateTime, dayRange, shortDay } from '../format';
import { readFilters } from '../overview/filters';
import { withFilters } from '../sales/links';
import {
  oneOf,
  Pager,
  PAGE_SIZE,
  readPage,
  Select,
  StorePicker,
  useParamsState,
} from '../ui/filters';
import { FormError, useCommand } from '../ui/form';
import { Load } from '../ui/load';
import { NoAccess, PageHeader, useWorkspace } from '../ui/page';
import { Panel } from '../ui/panel';
import { PeriodPicker } from '../ui/period-picker';
import { Empty, SkeletonRows } from '../ui/states';
import { announce } from '../ui/toast';
import { ReportTable } from './table';

const REPORTS: { type: ReportType; name: string }[] = [
  { type: 'days', name: 'Sales by day' },
  { type: 'channels', name: 'Sales by channel' },
  { type: 'products', name: 'Sales by product' },
  { type: 'orders', name: 'Orders' },
  { type: 'stores', name: 'Stores' },
];
const NOUNS: Record<ReportType, string> = {
  days: 'days',
  channels: 'channels',
  products: 'variants',
  orders: 'orders',
  stores: 'stores',
};

interface CsvFile {
  name: string;
  file: Blob;
}
function save({ name, file }: CsvFile) {
  const address = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = address;
  link.download = name;
  link.click();
  // The browser reads the file just after the click.
  window.setTimeout(() => URL.revokeObjectURL(address), 10_000);
  announce(`Exported ${name}`);
}

export default function ReportsPage() {
  const { workspace, api, app, can } = useWorkspace();
  const { params, get: param, update } = useParamsState();
  const filters = readFilters(params, workspace.stores);
  const allowed = can('reports:read');
  const choices = REPORTS.filter((item) => item.type !== 'orders' || can('orders:read'));
  const type =
    oneOf(
      param('type'),
      choices.map((item) => item.type),
    ) ?? 'days';
  const everyStore = type === 'stores';
  const store = filters?.store;
  const period = { from: filters?.from, to: filters?.to };

  const channels = useQuery({
    queryKey: ['sales', workspace.slug, 'channels', { store: store?.slug, ...period }],
    queryFn: () => get<SalesChannels>(`${api}/sales/channels`, { store: store?.slug, ...period }),
    enabled: allowed && !!store && !everyStore,
    placeholderData: keepPreviousData,
  });
  const known = channels.data?.channels;
  const channel = known ? known.find((item) => item.id === param('channel'))?.id : param('channel');
  const currencies = [...new Set(workspace.stores.map((item) => item.currency))];
  const currency = oneOf(param('currency'), currencies);

  const selection: Record<string, string | undefined> = {
    type,
    ...period,
    ...(everyStore ? { currency } : { store: store?.slug, channel }),
  };
  const page = readPage(param('page'));
  const query: typeof selection = {
    ...selection,
    page: String(page),
    limit: String(PAGE_SIZE),
  };
  const report = useQuery({
    queryKey: ['report', workspace.slug, query],
    queryFn: () => get<Report>(`${api}/reports/table`, query),
    enabled: allowed && !!store,
    // Another report has other columns, so only pages and filters keep the old rows.
    placeholderData: (old, before) =>
      (before?.queryKey[2] as typeof query | undefined)?.type === type ? old : undefined,
  });
  const canExport = can('reports:export');
  const taken = useQuery({
    queryKey: ['exports', workspace.slug],
    queryFn: () => get<Exports>(`${api}/reports/exports`),
    enabled: canExport,
  });
  const exportFile = useCommand<CsvFile>({ path: `${api}/reports/exports`, onSuccess: save });

  if (!allowed) return <NoAccess title="Reports" what="reports" />;
  if (!filters || !store) {
    return <Empty title="No stores yet">Reports appear once this workspace has a store.</Empty>;
  }

  const current = REPORTS.find((item) => item.type === type);
  const change = (changes: Record<string, string | undefined>) => {
    exportFile.reset();
    update(changes);
  };
  const orderList = (extra: Record<string, string>) =>
    withFilters(`${app}/orders`, { store: store.slug, channel, status: 'sales', ...extra });
  const linkFor = (ref: string, orders: number) => {
    if (type === 'products') return can('products:read') ? `${app}/products/${ref}` : null;
    if (type === 'orders') return `${app}/orders/${ref}`;
    if (type === 'channels') {
      return withFilters(`${app}/sales`, { store: store.slug, ...period, channel: ref });
    }
    if (type === 'stores') return withFilters(`${app}/sales`, { store: ref, ...period });
    return can('orders:read') && orders > 0 ? orderList({ from: ref, to: ref }) : null;
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        title="Reports"
        detail={
          everyStore
            ? 'Each store uses its own currency and time zone.'
            : `${store.currency}, ${store.timezone.replaceAll('_', ' ')} time.`
        }
      >
        <Select
          label="Report"
          icon={FileText}
          className="w-full lg:hidden"
          value={type}
          options={choices.map((item) => ({ value: item.type, label: item.name }))}
          onChange={(value) => change({ type: value })}
        />
        {everyStore ? (
          currencies.length > 1 && (
            <Select
              label="Currency"
              icon={Banknote}
              className="max-sm:min-w-[40%] max-sm:flex-1"
              set={!!currency}
              value={currency ?? ''}
              options={[
                { value: '', label: 'Every currency' },
                ...currencies.map((item) => ({ value: item, label: item })),
              ]}
              onChange={(value) => change({ currency: value })}
            />
          )
        ) : (
          <>
            <StorePicker
              className="max-sm:min-w-[40%] max-sm:flex-1"
              stores={workspace.stores}
              value={store.slug}
              onChange={(slug) => change({ store: slug, channel: undefined })}
            />
            <Select
              label="Channel"
              icon={Radio}
              className="max-sm:min-w-[40%] max-sm:flex-1"
              set={!!channel}
              value={channel ?? ''}
              options={[
                { value: '', label: 'All channels' },
                ...(known ?? []).map((item) => ({ value: item.id, label: item.name })),
              ]}
              onChange={(value) => change({ channel: value })}
            />
          </>
        )}
        <PeriodPicker
          from={filters.from}
          to={filters.to}
          today={store.today}
          onChange={(from, to) => change({ from, to })}
        />
        {canExport && (
          <button
            type="button"
            className="control control-primary max-sm:flex-1"
            disabled={exportFile.isPending || !report.data || report.isPlaceholderData}
            onClick={() => exportFile.mutate(selection)}
          >
            <Download size={16} aria-hidden />
            {exportFile.isPending ? 'Exporting…' : 'Export CSV'}
          </button>
        )}
      </PageHeader>
      <FormError error={exportFile.error} />

      <nav aria-label="Report" className="flex gap-5 border-b border-rule max-lg:hidden">
        {choices.map((item) => (
          <Link
            key={item.type}
            to={withFilters(`${app}/reports`, {
              type: item.type,
              store: store.slug,
              channel,
              from: param('from'),
              to: param('to'),
            })}
            aria-current={item.type === type ? 'page' : undefined}
            className="tab -mb-px inline-flex items-center"
          >
            {item.name}
          </Link>
        ))}
      </nav>

      <Panel
        title={current?.name ?? 'Report'}
        aside={<span className="text-[13px] text-muted">{dayRange(filters.from, filters.to)}</span>}
      >
        <Load
          query={report}
          what="the report"
          skeleton={<SkeletonRows label="Loading report" rows={8} />}
        >
          {(data) => (
            <>
              <Comparison report={data} everyStore={everyStore} />
              {data.rows.length ? (
                <>
                  <ReportTable
                    report={data}
                    name={current?.name ?? ''}
                    linkFor={linkFor}
                    last={page * PAGE_SIZE >= data.total}
                  />
                  <Pager
                    page={page}
                    total={data.total}
                    noun={NOUNS[type]}
                    onPage={(next) => update({ page: next > 1 ? String(next) : undefined })}
                  />
                </>
              ) : (
                <Empty title={page > 1 ? 'Nothing on this page' : 'No sales in these dates'}>
                  {page > 1 ? (
                    <button
                      type="button"
                      className="link"
                      onClick={() => update({ page: undefined })}
                    >
                      Go to the first page
                    </button>
                  ) : (
                    'Choose other dates or another channel.'
                  )}
                </Empty>
              )}
            </>
          )}
        </Load>
      </Panel>
      <p className="max-w-[75ch] text-[13px] text-muted">
        Net sales are gross sales minus discounts and returns, without shipping or tax. Confirmed
        and completed orders count on the day they were placed, paid or not. Drafts and cancelled
        orders do not.
      </p>

      {canExport ? (
        <Panel
          title="Recent exports"
          aside={
            <span className="text-[12.5px] text-muted">Files are not kept, only who took them</span>
          }
        >
          <Load
            query={taken}
            what="recent exports"
            skeleton={<SkeletonRows label="Loading recent exports" rows={2} />}
          >
            {(data) =>
              data.items.length ? (
                <ul>
                  {data.items.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-wrap justify-between gap-x-4 border-t border-line px-4 py-2.5 sm:px-5"
                    >
                      <span>{item.summary}</span>
                      <span className="text-[13px] text-muted">
                        {item.by}, {dateTime(item.at, store.timezone)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty title="Nothing exported yet">
                  A file has every row of the report, up to {count(MAX_EXPORT_ROWS)}.
                </Empty>
              )
            }
          </Load>
        </Panel>
      ) : (
        <p className="text-[13px] text-muted">
          Your role can read reports. Owners, operations and marketing can also export them.
        </p>
      )}
    </div>
  );
}

/** Which dates the change refers to, or why the columns are empty. */
function Comparison({ report, everyStore }: { report: Report; everyStore: boolean }) {
  if (!report.columns.some((column) => column.label === 'Previous net sales')) return null;
  const { comparison, previousPeriod } = report;
  const before = dayRange(previousPeriod.from, previousPeriod.to);
  let text = `Compared with ${before}.`;
  if (everyStore) text += ' Blank for a store whose records do not cover those dates.';
  else if (comparison?.coverage !== 'complete') {
    text = `No comparison with ${before}.${
      comparison?.recordsFrom ? ` Records start ${shortDay(comparison.recordsFrom)}.` : ''
    }`;
  }
  return <p className="px-4 pb-3 text-[13px] text-muted sm:px-5">{text}</p>;
}
