import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { ListFilter, OctagonAlert } from 'lucide-react';
import { Link } from 'react-router';
import { JOB_TYPES } from '@axis/commerce-domain';
import type { JobRow, Jobs } from '@axis/contracts';
import { JOB_FILTERS } from '@axis/contracts/choices';
import { get } from '../api';
import { count, dateTime, plural } from '../format';
import { oneOf, Select, useParamsState } from '../ui/filters';
import { Load } from '../ui/load';
import { NoAccess, PageHeader, useWorkspace } from '../ui/page';
import { Empty, SkeletonRows } from '../ui/states';
import { JOB_NAMES, JobTag, pace } from './common';

const TABS = [
  ['attention', 'Stopped'],
  ['waiting', 'Under way'],
  ['done', 'Finished'],
  ['all', 'All'],
] as const;
const NOTHING = {
  attention: ['Nothing has stopped', 'Jobs that stop after their last try appear here.'],
  waiting: ['Nothing is under way', 'Jobs usually finish within seconds.'],
  done: ['Nothing finished yet', 'Finished jobs appear here.'],
  all: ['No jobs yet', 'Webhooks, syncs, imports and alerts appear here as they run.'],
} as const;

export default function ActivityPage() {
  const { can } = useWorkspace();
  return can('activity:read') ? <Activity /> : <NoAccess title="Activity" what="activity" />;
}

function Activity() {
  const { workspace, api } = useWorkspace();
  const { params, get: param, update } = useParamsState();
  const chosen = oneOf(param('show'), ['all', ...JOB_FILTERS]) ?? 'all';
  const type = oneOf(param('type'), JOB_TYPES);
  const timezone = workspace.stores[0]?.timezone ?? 'UTC';
  const query = { show: chosen === 'all' ? undefined : chosen, type };
  const jobs = useInfiniteQuery({
    queryKey: ['jobs', workspace.slug, query],
    queryFn: ({ pageParam }) => get<Jobs>(`${api}/activity`, { ...query, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
    refetchInterval: ({ state }) => pace(!!state.data?.pages[0]?.counts.waiting),
  });
  const first = jobs.data?.pages[0];
  const total = first && first.counts.attention + first.counts.waiting + first.counts.done;
  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        title="Activity"
        detail={`Work done in the background, newest first. Times in ${timezone.replaceAll('_', ' ')}.`}
      />
      {first && <WorkerState worker={first.worker} waiting={first.counts.waiting} />}
      <section aria-label="Jobs" className="rounded-panel border border-line bg-panel">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-line px-4 sm:px-5">
          <nav
            aria-label="Jobs to show"
            className="mr-auto flex max-w-full gap-5 overflow-x-auto max-sm:gap-3"
          >
            {TABS.map(([value, label]) => {
              const next = new URLSearchParams(params);
              if (value === 'all') next.delete('show');
              else next.set('show', value);
              const amount = value === 'all' ? total : first?.counts[value];
              return (
                <Link
                  key={value}
                  to={`?${next}`}
                  preventScrollReset
                  aria-current={value === chosen ? 'page' : undefined}
                  className="tab inline-flex min-h-12 shrink-0 items-center gap-1.5 max-sm:gap-1"
                >
                  {label}
                  {amount !== undefined && (
                    <span className="text-[13px] font-normal tabular-nums">{count(amount)}</span>
                  )}
                </Link>
              );
            })}
          </nav>
          <Select
            label="Kind"
            icon={ListFilter}
            className="my-2 max-sm:w-full"
            set={!!type}
            value={type ?? ''}
            options={[
              { value: '', label: 'Any kind' },
              ...JOB_TYPES.map((value) => ({ value, label: JOB_NAMES[value] })),
            ]}
            onChange={(value) => update({ type: value })}
          />
        </div>
        <Load
          query={jobs}
          what="activity"
          skeleton={<SkeletonRows label="Loading activity" rows={8} />}
        >
          {(data) => {
            const rows = data.pages.flatMap((page) => page.items);
            if (!rows.length) {
              const [title, text] = NOTHING[chosen];
              return <Empty title={type ? `${title}: ${JOB_NAMES[type]}` : title}>{text}</Empty>;
            }
            return (
              <>
                <JobRows rows={rows} timezone={timezone} />
                {jobs.hasNextPage && (
                  <div className="border-t border-line px-4 py-3 sm:px-5">
                    <button
                      type="button"
                      className="control control-small"
                      disabled={jobs.isFetchingNextPage}
                      onClick={() => void jobs.fetchNextPage()}
                    >
                      {jobs.isFetchingNextPage ? 'Loading…' : 'Show older jobs'}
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

/** Silence is worth a warning, because then nothing below will move. */
function WorkerState({ worker, waiting }: { worker: Jobs['worker']; waiting: number }) {
  if (worker?.running) return null;
  return (
    <p
      role="status"
      className="flex items-start gap-2.5 rounded-control bg-caution-tint px-4 py-2.5 text-caution"
    >
      <OctagonAlert size={17} className="mt-0.5 shrink-0" aria-hidden />
      <span>
        <b className="font-semibold">No background worker is running.</b>{' '}
        {waiting
          ? `${plural(waiting, 'job')} will wait until one is started.`
          : 'New jobs will wait until one is started.'}
      </span>
    </p>
  );
}

export function JobRows({ rows, timezone }: { rows: JobRow[]; timezone: string }) {
  const { app } = useWorkspace();
  return (
    <ul>
      {rows.map((job) => (
        <li key={job.id} className="border-b border-line last:border-0">
          <Link
            to={`${app}/activity/${job.id}`}
            className="grid gap-x-5 gap-y-1 px-4 py-3 hover:bg-canvas sm:grid-cols-[1fr_auto] sm:px-5 md:grid-cols-[8.5rem_1fr_auto] md:items-center"
          >
            <span className="max-md:order-last max-sm:order-none max-md:col-start-1">
              <JobTag state={job.state} />
            </span>
            <span className="min-w-0">
              <span className="block font-medium break-words">{job.title}</span>
              <span className="block text-[13px] break-words text-muted">
                {job.nextInSeconds !== null
                  ? `${job.result ?? ''} Next try ${job.nextInSeconds ? `in about ${job.nextInSeconds} seconds` : 'now'}.`
                  : (job.result ?? JOB_NAMES[job.type])}
              </span>
            </span>
            <span className="text-[13px] text-muted tabular-nums sm:text-right">
              <span className="sm:block">{dateTime(job.at, timezone)}</span>
              <span className="sm:hidden">, </span>
              <span className="sm:block">{plural(job.tries, 'try', 'tries')}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
