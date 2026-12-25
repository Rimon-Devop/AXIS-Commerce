import { useQuery } from '@tanstack/react-query';
import {
  Check,
  CircleAlert,
  Clock,
  Equal,
  History,
  LoaderCircle,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react';
import { Fragment, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import type {
  InboxItem,
  Integration,
  ScenarioResult,
  SyncRun,
  SyncStarted,
  TestResult,
} from '@axis/contracts';
import { SHOP_ANSWERS, SYNC_INTERVALS, type ShopScenario } from '@axis/contracts/choices';
import { get } from '../api';
import { count, dateTime, plural } from '../format';
import { pace, PROBLEM_NAMES } from '../activity/common';
import { NotFound } from '../pages/not-found';
import { Actions, FormError, readForm, SelectField, useCommand } from '../ui/form';
import { Load } from '../ui/load';
import { isMissing } from '../ui/missing';
import { Modal } from '../ui/modal';
import { NoAccess, PageHeader, useWorkspace } from '../ui/page';
import { Panel } from '../ui/panel';
import { Empty, SkeletonRows } from '../ui/states';
import { Tag } from '../ui/status';
import { announce } from '../ui/toast';
import { ANSWER_NAMES, INTERVAL_NAMES, SimulatedNote, StateTag } from './common';

export default function IntegrationPage() {
  const { can } = useWorkspace();
  const { id = '' } = useParams();
  return can('integrations:read') ? (
    <IntegrationView key={id} id={id} />
  ) : (
    <NoAccess title="Integration" what="integrations" />
  );
}

function IntegrationView({ id }: { id: string }) {
  const { workspace, api, app } = useWorkspace();
  const integration = useQuery({
    queryKey: ['integration', workspace.slug, id],
    queryFn: () => get<Integration>(`${api}/integrations/${encodeURIComponent(id)}`),
    refetchInterval: ({ state }) => pace(!!state.data?.waiting),
  });
  if (isMissing(integration.error)) return <NotFound />;
  if (integration.data) return <Details integration={integration.data} />;
  return (
    <div className="space-y-5">
      <PageHeader title="Integration" back={{ to: `${app}/integrations`, label: 'Integrations' }} />
      <div className="rounded-panel border border-line bg-panel">
        <Load
          query={integration}
          what="this integration"
          skeleton={<SkeletonRows label="Loading the integration" rows={6} />}
        >
          {() => null}
        </Load>
      </div>
    </div>
  );
}

function Details({ integration }: { integration: Integration }) {
  const { workspace, api, app, can } = useWorkspace();
  const [editing, setEditing] = useState(false);
  const { id, version, state, problem, stopped } = integration;
  const timezone =
    workspace.stores.find((store) => store.slug === integration.store.slug)?.timezone ?? 'UTC';
  const time = (at: string) => dateTime(at, timezone);
  const path = `${api}/integrations/${id}`;
  const paused = state === 'paused';
  const syncing = integration.runs[0]?.state === 'running';

  const sync = useCommand<SyncStarted>({
    path: `${path}/sync`,
    onSuccess: () => announce('Sync started'),
  });
  const test = useCommand<TestResult>({ path: `${path}/test`, onSuccess: () => undefined });
  const toggle = useCommand({
    method: 'PATCH',
    path,
    onSuccess: () => announce(paused ? 'Integration resumed' : 'Integration paused'),
  });
  const error = sync.error ?? test.error ?? toggle.error;
  const address = window.location.origin + integration.webhookPath;
  const facts: [string, ReactNode][] = [
    [
      'Last successful sync',
      integration.lastSyncAt ? (
        <span className={integration.stale ? 'text-caution' : ''}>
          {time(integration.lastSyncAt)}
          {integration.stale && ', over 24 hours ago'}
        </span>
      ) : (
        'Never'
      ),
    ],
    ['Last webhook', integration.lastEventAt ? time(integration.lastEventAt) : 'None yet'],
    ['Orders in AXIS', count(integration.orders)],
    [
      'Background jobs',
      <>
        {stopped ? (
          <Link className="link" to={`${app}/activity?show=attention`}>
            {count(stopped)} stopped
          </Link>
        ) : (
          'None stopped'
        )}
        , {count(integration.waiting)} under way
      </>,
    ],
    ['Automatic sync', paused ? 'Paused' : INTERVAL_NAMES[integration.everyMinutes]],
    ['Simulated shop', ANSWER_NAMES[integration.answer]],
    ['Reads', 'Orders, products and stock levels'],
    ['Changes in the shop', 'None. The adapter can only read'],
    ['Webhook address', <span className="font-mono text-[12.5px] break-all">{address}</span>],
  ];
  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        title={integration.name}
        back={{ to: `${app}/integrations`, label: 'Integrations' }}
        mark={<StateTag state={state} />}
        detail={`Orders and stock of ${integration.store.name}, ${timezone.replaceAll('_', ' ')} time`}
      >
        {can('integrations:write') && (
          <>
            <button
              type="button"
              className="control max-sm:flex-1"
              onClick={() => setEditing(true)}
            >
              Settings
            </button>
            <button
              type="button"
              className="control max-sm:flex-1"
              disabled={toggle.isPending}
              onClick={() =>
                toggle.mutate({
                  ...{
                    version,
                    answer: integration.answer,
                    everyMinutes: integration.everyMinutes,
                  },
                  state: paused ? 'active' : 'paused',
                })
              }
            >
              {paused ? 'Resume' : 'Pause'}
            </button>
          </>
        )}
        {can('integrations:run') && (
          <>
            <button
              type="button"
              className="control max-sm:flex-1"
              disabled={test.isPending}
              onClick={() => test.mutate({ version })}
            >
              {test.isPending ? 'Testing…' : 'Test connection'}
            </button>
            <button
              type="button"
              className="control control-primary max-sm:flex-1"
              disabled={paused || syncing || sync.isPending}
              onClick={() => sync.mutate({ version })}
            >
              <RefreshCw size={15} aria-hidden />
              {syncing ? 'Syncing…' : 'Sync now'}
            </button>
          </>
        )}
      </PageHeader>
      <SimulatedNote>
        This shop lives inside AXIS and no real shop is contacted. The WooCommerce adapter is
        implemented and simulator tested, external sandbox not verified.
      </SimulatedNote>
      <FormError error={error} />
      <div role="status">
        {test.data && !error && (
          <p
            className={`rounded-control px-4 py-2.5 ${test.data.ok ? 'bg-positive-tint text-positive' : 'bg-negative-tint text-negative'}`}
          >
            {test.data.message}
          </p>
        )}
      </div>
      {paused && (
        <p className="rounded-control bg-caution-tint px-4 py-2.5 text-caution">
          Paused. Webhooks are turned away and nothing is synced. After you resume, a sync brings
          what was missed.
        </p>
      )}
      {problem && (
        <p
          role="alert"
          className="flex items-start gap-2.5 rounded-control bg-negative-tint px-4 py-2.5 text-negative"
        >
          <CircleAlert size={17} className="mt-0.5 shrink-0" aria-hidden />
          <span>
            <b className="font-semibold">{PROBLEM_NAMES[problem.category]}.</b> {problem.message}{' '}
            Last seen {time(problem.at)}. What AXIS shows is from before.
          </span>
        </p>
      )}
      <div className="grid items-start gap-4 sm:gap-5 lg:grid-cols-[2fr_3fr]">
        <div className="min-w-0 space-y-4 sm:space-y-5">
          <Panel title="State">
            <dl className="grid gap-x-5 gap-y-1.5 grid-cols-[auto_1fr] px-4 pb-4 sm:px-5 sm:pb-5">
              {facts.map(([label, value]) => (
                <Fragment key={label}>
                  <dt className="text-muted">{label}</dt>
                  <dd className="min-w-0 break-words">{value}</dd>
                </Fragment>
              ))}
            </dl>
          </Panel>
          {can('integrations:run') && !paused && <Scenarios path={path} />}
        </div>
        <div className="min-w-0 space-y-4 sm:space-y-5">
          <Panel title="Syncs">
            {integration.runs.length ? (
              <ul>
                {integration.runs.map((run) => (
                  <Run key={run.id} run={run} time={time} />
                ))}
              </ul>
            ) : (
              <Empty title="No sync yet">A sync reads every change since the one before it.</Empty>
            )}
          </Panel>
          <Panel title="Webhooks received">
            {integration.inbox.length ? (
              <ul>
                {integration.inbox.map((item) => (
                  <Received key={item.id} item={item} time={time} />
                ))}
              </ul>
            ) : (
              <Empty title="None yet">
                The shop sends one when an order is placed, changed or deleted.
              </Empty>
            )}
          </Panel>
        </div>
      </div>
      {editing && (
        <SettingsDialog integration={integration} path={path} onClose={() => setEditing(false)} />
      )}
    </div>
  );
}

const RUN_TAGS = {
  running: { tone: 'info', icon: LoaderCircle, children: 'Running' },
  succeeded: { tone: 'positive', icon: Check, children: 'Done' },
  failed: { tone: 'negative', icon: X, children: 'Failed' },
} as const;
/** The whole row is about one job, so its name leads there. */
function Run({ run, time }: { run: SyncRun; time: (at: string) => string }) {
  const { app, can } = useWorkspace();
  const when = time(run.startedAt);
  return (
    <li className="border-t border-line px-4 py-3 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span>
          {can('activity:read') ? (
            <Link className="link" to={`${app}/activity/${run.jobId}`}>
              {when}
            </Link>
          ) : (
            when
          )}
          , {run.startedBy === 'Schedule' ? 'automatic' : run.startedBy}
        </span>
        <Tag {...RUN_TAGS[run.state]} />
      </div>
      <p className="text-[13px] text-muted">
        {run.state === 'failed' && !run.seen
          ? 'Nothing was read.'
          : `${plural(run.seen, 'order')} read: ${count(run.created)} new, ${count(run.updated)} updated, ${count(run.unchanged)} unchanged${run.rejected ? `, ${count(run.rejected)} refused` : ''}.`}
      </p>
      {run.issues.map((issue) => (
        <p key={issue} className="text-[13px] break-words text-negative">
          {issue}
        </p>
      ))}
    </li>
  );
}

const OUTCOMES = {
  waiting: { tone: 'info', icon: Clock, children: 'Waiting' },
  created: { tone: 'positive', icon: Plus, children: 'New order' },
  updated: { tone: 'positive', icon: Check, children: 'Updated' },
  unchanged: { tone: 'neutral', icon: Equal, children: 'Nothing new' },
  stale: { tone: 'neutral', icon: History, children: 'Older, ignored' },
  failed: { tone: 'negative', icon: X, children: 'Failed' },
} as const;
const TOPICS: Record<string, string> = {
  'order.created': 'created',
  'order.updated': 'changed',
  'order.deleted': 'deleted',
  'order.restored': 'restored',
};
function Received({ item, time }: { item: InboxItem; time: (at: string) => string }) {
  const { app, can } = useWorkspace();
  const title = `${item.order ? `Order ${item.order}` : 'An order'} ${TOPICS[item.topic] ?? item.topic}`;
  return (
    <li className="border-t border-line px-4 py-3 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        {item.jobId && can('activity:read') ? (
          <Link className="link" to={`${app}/activity/${item.jobId}`}>
            {title}
          </Link>
        ) : (
          title
        )}
        <Tag {...OUTCOMES[item.outcome]} />
      </div>
      <p className="text-[13px] break-words text-muted">
        {time(item.receivedAt)}
        {item.repeats > 0 &&
          `. Sent ${item.repeats === 1 ? 'once more' : `${count(item.repeats)} more times`}, counted once`}
        . Delivery {item.deliveryId.slice(0, 8)}
      </p>
    </li>
  );
}

const SCENARIOS: Record<ShopScenario, [string, string]> = {
  newOrder: ['New order', 'Arrives as a signed webhook'],
  orderChanged: ['Order completed', 'The newest open order was sent'],
  repeated: ['Same message twice', 'Must count once'],
  outOfOrder: ['Messages in the wrong order', 'Older news must not win'],
  lost: ['Lost message', 'Only the next sync finds the order'],
  forged: ['Forged message', 'Wrong signature, must be refused'],
  wrongCurrency: ['Order in dollars', 'Cannot be saved, needs a person'],
};
const ANSWERS: Record<string, string> = {
  accepted: 'accepted',
  duplicate: 'recognised as a repeat',
};
function Scenarios({ path }: { path: string }) {
  const [shown, setShown] = useState<{ label: string; result: ScenarioResult } | null>(null);
  const [label, setLabel] = useState('');
  const run = useCommand<ScenarioResult>({
    path: `${path}/scenarios`,
    onSuccess: (result) => setShown({ label, result }),
  });
  return (
    <Panel title="Let something happen in the shop">
      <ul>
        {Object.entries(SCENARIOS).map(([scenario, [name, detail]]) => (
          <li key={scenario} className="border-t border-line">
            <button
              type="button"
              className="block min-h-11 w-full px-4 py-2 text-left hover:bg-canvas disabled:opacity-60 sm:px-5"
              disabled={run.isPending}
              onClick={() => {
                setLabel(name);
                run.mutate({ scenario });
              }}
            >
              <span className="font-medium text-brand-strong">{name}</span>
              <span className="block text-[13px] text-muted">{detail}</span>
            </button>
          </li>
        ))}
      </ul>
      <div
        role="status"
        className="border-t border-line px-4 py-3 text-[13px] empty:hidden sm:px-5"
      >
        {shown && !run.error && (
          <p>
            <b className="font-semibold">{shown.label}:</b> order {shown.result.order}.{' '}
            {shown.result.answers.length
              ? shown.result.answers
                  .map(
                    ({ status, result }, i) =>
                      `Message ${i + 1} was ${ANSWERS[result] ?? `refused (${status}). ${result}`}`,
                  )
                  .join('. ')
                  .replace(/\.?$/, '.')
              : 'No message reached AXIS.'}
          </p>
        )}
      </div>
      {run.error && (
        <div className="px-4 pb-4 sm:px-5">
          <FormError error={run.error} />
        </div>
      )}
    </Panel>
  );
}

function SettingsDialog(props: { integration: Integration; path: string; onClose: () => void }) {
  const { integration, path, onClose } = props;
  const save = useCommand({
    method: 'PATCH',
    path,
    onSuccess: () => {
      announce('Settings saved');
      onClose();
    },
  });
  return (
    <Modal title={`Settings of ${integration.name}`} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          const { answer, everyMinutes } = readForm(event);
          const { version, state } = integration;
          save.mutate({ version, state, answer, everyMinutes: Number(everyMinutes) });
        }}
      >
        <SelectField
          label="Automatic sync"
          name="everyMinutes"
          defaultValue={integration.everyMinutes}
          hint="Finds what webhooks missed. The first one runs after this time."
        >
          {SYNC_INTERVALS.map((minutes) => (
            <option key={minutes} value={minutes}>
              {INTERVAL_NAMES[minutes]}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Simulated shop"
          name="answer"
          defaultValue={integration.answer}
          hint="Shows how AXIS deals with a shop that is slow or down."
        >
          {SHOP_ANSWERS.map((answer) => (
            <option key={answer} value={answer}>
              {ANSWER_NAMES[answer]}
            </option>
          ))}
        </SelectField>
        <FormError error={save.error} />
        <Actions submit="Save settings" busy={save.isPending} onCancel={onClose} />
      </form>
    </Modal>
  );
}
