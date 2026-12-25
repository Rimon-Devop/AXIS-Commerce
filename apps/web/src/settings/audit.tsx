import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { AuditLog } from '@axis/contracts';
import { get } from '../api';
import { dateTime } from '../format';
import { oneOf, useParamsState } from '../ui/filters';
import { Load } from '../ui/load';
import { NoAccess, PageHeader, useWorkspace } from '../ui/page';
import { Empty, SkeletonRows } from '../ui/states';
import { SettingsTabs } from './tabs';

const GROUPS = [
  ['all', 'Everything'],
  ['orders', 'Orders and customers'],
  ['stock', 'Products and stock'],
  ['settings', 'Settings and team'],
  ['background', 'Integrations and jobs'],
] as const;
/** Where the changed thing can be opened. Others have no page of their own. */
const PAGES: Record<string, string> = {
  order: 'orders',
  customer: 'customers',
  product: 'products',
  integration: 'integrations',
  import: 'integrations/imports',
  job: 'activity',
};

export default function AuditPage() {
  const { can } = useWorkspace();
  return can('audit:read') ? <Audit /> : <NoAccess title="Audit log" what="the audit log" />;
}

function Audit() {
  const { workspace, api, app } = useWorkspace();
  const { get: param, update } = useParamsState();
  const chosen =
    oneOf(
      param('group'),
      GROUPS.map(([value]) => value),
    ) ?? 'all';
  const group = chosen === 'all' ? undefined : chosen;
  const timezone = workspace.stores[0]?.timezone ?? 'UTC';
  const log = useInfiniteQuery({
    queryKey: ['audit-log', workspace.slug, group],
    queryFn: ({ pageParam }) => get<AuditLog>(`${api}/audit-log`, { group, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });
  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        title="Audit log"
        detail={`Who changed what, newest first. AXIS never edits or deletes an entry. Times in ${timezone.replaceAll('_', ' ')}.`}
      />
      <SettingsTabs />
      <section aria-label="Changes" className="rounded-panel border border-line bg-panel">
        <div
          role="group"
          aria-label="Show"
          className="flex gap-5 overflow-x-auto border-b border-line px-4 pt-1.5 sm:px-5"
        >
          {GROUPS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              className="tab -mb-px"
              aria-pressed={value === chosen}
              onClick={() => update({ group: value === 'all' ? undefined : value })}
            >
              {label}
            </button>
          ))}
        </div>
        <Load
          query={log}
          what="the audit log"
          skeleton={<SkeletonRows label="Loading the audit log" rows={8} />}
        >
          {(data) => {
            const rows = data.pages.flatMap((page) => page.items);
            if (!rows.length) return <Empty title="No changes yet">Changes appear here.</Empty>;
            return (
              <>
                <ul>
                  {rows.map((entry) => {
                    const page = PAGES[entry.resource];
                    return (
                      <li
                        key={entry.id}
                        className="grid gap-x-5 gap-y-0.5 border-b border-line px-4 py-2.5 last:border-0 sm:grid-cols-[10.5rem_1fr_11rem] sm:px-5"
                      >
                        <span className="text-muted tabular-nums max-sm:text-[13px]">
                          {dateTime(entry.at, timezone)}
                        </span>
                        <span className="min-w-0 break-words">
                          {page ? (
                            <Link className="link" to={`${app}/${page}/${entry.resourceId}`}>
                              {entry.subject ?? entry.summary}
                            </Link>
                          ) : (
                            entry.summary
                          )}
                          {page && entry.subject && `: ${entry.summary}`}
                        </span>
                        <span className="break-words text-muted">{entry.who}</span>
                      </li>
                    );
                  })}
                </ul>
                {log.hasNextPage && (
                  <div className="border-t border-line px-4 py-3 sm:px-5">
                    <button
                      type="button"
                      className="control control-small"
                      disabled={log.isFetchingNextPage}
                      onClick={() => void log.fetchNextPage()}
                    >
                      {log.isFetchingNextPage ? 'Loading…' : 'Show older changes'}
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
