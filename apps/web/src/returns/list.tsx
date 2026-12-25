import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { ReturnRow, Returns, Store } from '@axis/contracts';
import { get } from '../api';
import { count, dateTime, money, plural } from '../format';
import {
  oneOf,
  PAGE_SIZE,
  Pager,
  pickStore,
  readPage,
  StorePicker,
  useParamsState,
} from '../ui/filters';
import { Load } from '../ui/load';
import { NoAccess, PageHeader, useWorkspace } from '../ui/page';
import { Empty, SkeletonRows } from '../ui/states';
import { ReturnTag } from '../ui/status';
import { REASONS } from './words';

const TABS = [
  ['all', 'All'],
  ['requested', 'Requested'],
  ['approved', 'Approved'],
  ['received', 'Received'],
  ['completed', 'Completed'],
  ['rejected', 'Rejected'],
] as const;

const NEXT: Record<(typeof TABS)[number][0], string> = {
  all: 'Start one from a completed order.',
  requested: 'New requests wait here for a decision.',
  approved: 'Approved returns wait here until the goods arrive.',
  received: 'Returns wait here for their refund once the goods have arrived.',
  completed: 'Refunded returns are kept here.',
  rejected: 'Rejected returns are kept here with their reason.',
};

export default function ReturnsPage() {
  const { workspace, can } = useWorkspace();
  const { get: param } = useParamsState();
  const store = pickStore(workspace, param('store'));
  if (!can('returns:read')) return <NoAccess title="Returns" what="returns" />;
  if (!store) {
    return <Empty title="No stores yet">Returns appear once this workspace has a store.</Empty>;
  }
  return <ReturnList key={store.slug} store={store} />;
}

function ReturnList({ store }: { store: Store }) {
  const { workspace, api } = useWorkspace();
  const { get: param, update } = useParamsState();
  const tab =
    oneOf(
      param('status'),
      TABS.map(([value]) => value),
    ) ?? 'all';
  const page = readPage(param('page'));
  const query = {
    store: store.slug,
    status: tab === 'all' ? undefined : tab,
    page: String(page),
    limit: String(PAGE_SIZE),
  };
  const returns = useQuery({
    queryKey: ['returns', workspace.slug, query],
    queryFn: () => get<Returns>(`${api}/returns`, query),
    placeholderData: keepPreviousData,
  });
  const counts = returns.data?.counts;
  const numberOf = (value: (typeof TABS)[number][0]) =>
    counts && (value === 'all' ? Object.values(counts).reduce((a, b) => a + b, 0) : counts[value]);

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader title="Returns" detail="Refunds are simulated. No money moves.">
        <StorePicker
          stores={workspace.stores}
          value={store.slug}
          onChange={(slug) => update({ store: slug, page: undefined })}
        />
      </PageHeader>

      <div
        role="group"
        aria-label="State"
        className="-mx-4 flex gap-5 overflow-x-auto border-b border-rule px-4 sm:mx-0 sm:px-0"
      >
        {TABS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            className="tab -mb-px shrink-0"
            aria-pressed={tab === value}
            onClick={() => update({ status: value === 'all' ? undefined : value, page: undefined })}
          >
            {label}
            {counts && (
              <span className="ml-1.5 font-normal text-muted tabular-nums">
                {count(numberOf(value) ?? 0)}
              </span>
            )}
          </button>
        ))}
      </div>

      <section aria-label="Return list" className="rounded-panel border border-line bg-panel">
        <Load
          query={returns}
          what="returns"
          skeleton={<SkeletonRows label="Loading returns" rows={7} />}
        >
          {(data) =>
            data.items.length ? (
              <>
                <Rows rows={data.items} timezone={store.timezone} />
                <Pager
                  page={page}
                  total={data.total}
                  noun="returns"
                  onPage={(next) => update({ page: next > 1 ? String(next) : undefined })}
                />
              </>
            ) : (
              <Empty title={tab === 'all' ? 'No returns yet' : `No ${tab} returns`}>
                {store.type === 'imported'
                  ? `Orders from ${store.name} are returned in the store they come from.`
                  : NEXT[tab]}
              </Empty>
            )
          }
        </Load>
      </section>
    </div>
  );
}

/** Zero for a rejected return would look like a refund, so it gets a dash. */
const refund = (row: ReturnRow) =>
  row.status === 'rejected' ? '–' : money(row.refundMinor, row.currency);

function Rows({ rows, timezone }: { rows: ReturnRow[]; timezone: string }) {
  const { app } = useWorkspace();
  const link = 'font-semibold text-brand-strong after:absolute after:inset-0';
  return (
    <>
      <table className="grid-table hidden sm:table">
        <thead>
          <tr>
            <th scope="col">Return</th>
            <th scope="col" className="max-md:hidden">
              Requested
            </th>
            <th scope="col">Customer</th>
            <th scope="col" className="lg:max-[1380px]:hidden max-lg:hidden">
              Reason
            </th>
            <th scope="col">State</th>
            <th scope="col" className="num">
              Units
            </th>
            <th scope="col" className="num">
              Refund
            </th>
          </tr>
        </thead>
        <tbody className="whitespace-nowrap tabular-nums">
          {rows.map((row) => (
            <tr key={row.id} className="relative hover:bg-canvas/70">
              <th scope="row">
                <Link to={`${app}/returns/${row.id}`} className={link}>
                  {row.returnNo}
                </Link>
              </th>
              <td className="text-muted max-md:hidden">{dateTime(row.requestedAt, timezone)}</td>
              <td>{row.customer}</td>
              <td className="lg:max-[1380px]:hidden max-lg:hidden">{REASONS[row.reason]}</td>
              <td>
                <ReturnTag value={row.status} />
              </td>
              <td className="num">{count(row.units)}</td>
              <td className="num">{refund(row)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="sm:hidden">
        {rows.map((row) => (
          <li
            key={row.id}
            className="relative space-y-1 border-b border-line px-4 py-3 last:border-0"
          >
            <p className="flex justify-between gap-3">
              <Link to={`${app}/returns/${row.id}`} className={link}>
                {row.returnNo}
              </Link>
              <span className="tabular-nums">{refund(row)}</span>
            </p>
            <p>
              {row.customer}, {plural(row.units, 'unit')}
            </p>
            <p className="flex items-center justify-between gap-3 text-[13px] text-muted">
              <ReturnTag value={row.status} />
              {dateTime(row.requestedAt, timezone)}
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}
