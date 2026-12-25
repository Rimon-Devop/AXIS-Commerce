import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { Automations, DailySummary, Integrations } from '@axis/contracts';
import { get } from '../api';
import { count, dateTime, fullDay, money, plural } from '../format';
import { INTERVAL_NAMES } from '../integrations/common';
import { FormError, useCommand } from '../ui/form';
import { Load } from '../ui/load';
import { NoAccess, PageHeader, useWorkspace } from '../ui/page';
import { Panel } from '../ui/panel';
import { Empty, SkeletonRows } from '../ui/states';
import { announce } from '../ui/toast';

const RULES = [
  [
    'lowStock',
    'Low-stock alerts',
    'When a product falls to its reorder point. Once per fall: the next alert needs a recovery first.',
  ],
  [
    'dailySummary',
    'Daily summary',
    'Orders, sales and open problems of each store, once a day is over.',
  ],
] as const;

export default function AutomationsPage() {
  const { can } = useWorkspace();
  return can('activity:read') ? (
    <AutomationList />
  ) : (
    <NoAccess title="Automations" what="automations" />
  );
}

function AutomationList() {
  const { workspace, api } = useWorkspace();
  const automations = useQuery({
    queryKey: ['automations', workspace.slug],
    queryFn: () => get<Automations>(`${api}/automations`),
    refetchInterval: 15_000,
  });
  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        title="Automations"
        detail="What AXIS does by itself. It tells people inside AXIS only, never by email or SMS."
      />
      <Panel title="Rules">
        <Load
          query={automations}
          what="automations"
          skeleton={<SkeletonRows label="Loading automations" rows={3} />}
        >
          {(data) => <Rules settings={data} />}
        </Load>
      </Panel>
      <Panel title="Daily summaries">
        <Load
          query={automations}
          what="summaries"
          skeleton={<SkeletonRows label="Loading summaries" rows={3} />}
        >
          {({ summaries, dailySummary }) =>
            summaries.length ? (
              <div className="divide-y divide-line border-t border-line">
                {summaries.map((summary) => (
                  <Summary key={summary.id} summary={summary} />
                ))}
              </div>
            ) : (
              <Empty title="No summary yet">
                {dailySummary
                  ? 'The background worker writes one for the last finished day.'
                  : 'Switch the daily summary on to get one.'}
              </Empty>
            )
          }
        </Load>
      </Panel>
    </div>
  );
}

function Rules({ settings }: { settings: Automations }) {
  const { workspace, api, app, can } = useWorkspace();
  const canWrite = can('automations:write');
  const save = useCommand({
    method: 'PATCH',
    path: `${api}/automations`,
    onSuccess: () => announce('Automation saved'),
  });
  const shops = useQuery({
    queryKey: ['integrations', workspace.slug],
    queryFn: () => get<Integrations>(`${api}/integrations`),
    enabled: can('integrations:read'),
  });
  const { version, lowStock, dailySummary } = settings;
  const row = 'flex items-start gap-4 border-t border-line px-4 py-3.5 sm:px-5';
  return (
    <>
      <ul>
        {RULES.map(([name, label, detail]) => (
          <li key={name} className={row}>
            <div className="mr-auto min-w-0">
              <p id={`rule-${name}`} className="font-medium">
                {label}
              </p>
              <p id={`rule-${name}-detail`} className="max-w-[65ch] text-muted">
                {detail}
              </p>
            </div>
            {canWrite ? (
              <button
                type="button"
                role="switch"
                aria-checked={settings[name]}
                aria-labelledby={`rule-${name}`}
                aria-describedby={`rule-${name}-detail`}
                disabled={save.isPending}
                className="switch shrink-0"
                onClick={() =>
                  save.mutate({ version, lowStock, dailySummary, [name]: !settings[name] })
                }
              >
                <span aria-hidden>{settings[name] ? 'On' : 'Off'}</span>
              </button>
            ) : (
              <p className="shrink-0 font-medium">{settings[name] ? 'On' : 'Off'}</p>
            )}
          </li>
        ))}
        {shops.data?.items.map((shop) => (
          <li key={shop.id} className={row}>
            <div className="mr-auto min-w-0">
              <p className="font-medium">Automatic sync with {shop.name}</p>
              <p className="text-muted">
                {shop.state === 'paused'
                  ? 'The integration is paused.'
                  : 'Finds what webhooks missed.'}{' '}
                <Link className="link" to={`${app}/integrations/${shop.id}`}>
                  Change it on the integration
                </Link>
              </p>
            </div>
            <p className="shrink-0 font-medium">{INTERVAL_NAMES[shop.everyMinutes]}</p>
          </li>
        ))}
      </ul>
      {save.error && (
        <div className="px-4 pb-4 sm:px-5">
          <FormError error={save.error} />
        </div>
      )}
    </>
  );
}

function Summary({ summary }: { summary: DailySummary }) {
  const { workspace } = useWorkspace();
  const timezone = workspace.stores[0]?.timezone ?? 'UTC';
  return (
    <article aria-label={fullDay(summary.day)} className="px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h3 className="font-semibold">{fullDay(summary.day)}</h3>
        <p className="text-[13px] text-muted">Written {dateTime(summary.at, timezone)}</p>
      </div>
      <ul className="mt-2 grid gap-x-8 gap-y-4 md:grid-cols-2 xl:grid-cols-3">
        {summary.stores.map((store) => (
          <li key={store.name} className="min-w-0">
            <p className="flex justify-between gap-4 border-b border-line pb-1 font-medium">
              <span>{store.name}</span>
              <span className="tabular-nums">{money(store.netSalesMinor, store.currency)}</span>
            </p>
            <p className="mt-1 text-muted">
              {plural(store.orderCount, 'order')}. {count(store.open)} to send
              {store.late > 0 && `, ${count(store.late)} of them late`}. {count(store.low)} low and{' '}
              {count(store.out)} out of stock.
            </p>
          </li>
        ))}
      </ul>
      {summary.stoppedJobs > 0 && (
        <p className="mt-3 text-caution">
          {plural(summary.stoppedJobs, 'background job')} had stopped and needed attention.
        </p>
      )}
    </article>
  );
}
