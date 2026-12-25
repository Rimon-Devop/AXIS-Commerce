import { useQuery } from '@tanstack/react-query';
import { Fragment, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import type { Job } from '@axis/contracts';
import type { Permission } from '@axis/contracts/permissions';
import { get } from '../api';
import { clock, dateTime, plural } from '../format';
import { NotFound } from '../pages/not-found';
import { Actions, FormError, useCommand } from '../ui/form';
import { Load } from '../ui/load';
import { isMissing } from '../ui/missing';
import { Modal } from '../ui/modal';
import { NoAccess, PageHeader, useWorkspace } from '../ui/page';
import { Panel } from '../ui/panel';
import { Empty, SkeletonRows } from '../ui/states';
import { announce } from '../ui/toast';
import { JOB_NAMES, JobTag, pace, PROBLEM_NAMES, span } from './common';

const LINKS: Record<NonNullable<Job['link']>['kind'], [string, Permission]> = {
  integration: ['Open the integration', 'integrations:read'],
  import: ['Open the file', 'imports:write'],
  inventory: ['Open the stock', 'inventory:read'],
  summary: ['Open the summary', 'activity:read'],
};
function pathOf({ kind, id, store }: NonNullable<Job['link']>): string {
  if (kind === 'integration') return `integrations/${id}`;
  if (kind === 'import') return `integrations/imports/${id}`;
  if (kind === 'summary') return 'automations';
  return `inventory?${new URLSearchParams({ ...(store ? { store } : {}), q: id })}`;
}

export default function JobPage() {
  const { can } = useWorkspace();
  const { id = '' } = useParams();
  return can('activity:read') ? (
    <JobView key={id} id={id} />
  ) : (
    <NoAccess title="Job" what="activity" />
  );
}

function JobView({ id }: { id: string }) {
  const { workspace, api, app } = useWorkspace();
  const back = { to: `${app}/activity`, label: 'Activity' };
  const job = useQuery({
    queryKey: ['job', workspace.slug, id],
    queryFn: () => get<Job>(`${api}/activity/${encodeURIComponent(id)}`),
    refetchInterval: ({ state }) =>
      pace(['queued', 'running', 'retrying'].includes(state.data?.state ?? '')),
  });
  if (isMissing(job.error)) return <NotFound />;
  if (!job.data) {
    return (
      <div className="space-y-5">
        <PageHeader title="Job" back={back} />
        <div className="rounded-panel border border-line bg-panel">
          <Load query={job} what="this job" skeleton={<SkeletonRows label="Loading the job" />}>
            {() => null}
          </Load>
        </div>
      </div>
    );
  }
  return <Details job={job.data} back={back} />;
}

function Details({ job, back }: { job: Job; back: { to: string; label: string } }) {
  const { workspace, api, app, can } = useWorkspace();
  const [closing, setClosing] = useState(false);
  const timezone = workspace.stores[0]?.timezone ?? 'UTC';
  const retry = useCommand({
    path: `${api}/activity/${job.id}/retry`,
    onSuccess: () => announce('Queued for another try'),
  });
  const facts: [string, ReactNode][] = [
    ['Kind', JOB_NAMES[job.type]],
    ['Created', `${dateTime(job.at, timezone)}, ${timezone.replaceAll('_', ' ')} time`],
    ['Tries', `${job.tries} of ${job.limit}`],
    [
      'Correlation ID',
      <span className="font-mono text-[12.5px] break-all">{job.correlationId}</span>,
    ],
  ];
  const [label, permission] = job.link ? LINKS[job.link.kind] : [];
  if (job.link && permission && can(permission)) {
    facts.push([
      'About',
      <Link className="link" to={`${app}/${pathOf(job.link)}`}>
        {label}
      </Link>,
    ]);
  }
  const busy = retry.isPending;
  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader title={job.title} back={back} mark={<JobTag state={job.state} />}>
        {job.canClose && (
          <button type="button" className="control max-sm:flex-1" onClick={() => setClosing(true)}>
            Close without retry
          </button>
        )}
        {job.canRetry && (
          <button
            type="button"
            className="control control-primary max-sm:flex-1"
            disabled={busy}
            onClick={() => retry.mutate({ tries: job.tries })}
          >
            {busy ? 'Queueing…' : 'Try again'}
          </button>
        )}
      </PageHeader>
      <FormError error={retry.error} />
      {job.canClose && !job.canRetry && (
        <p className="text-muted">This job has used all its tries, so it can only be closed.</p>
      )}
      <div className="grid items-start gap-4 sm:gap-5 lg:grid-cols-[3fr_2fr]">
        <Panel title="What happened">
          {job.attempts.length ? (
            <Attempts job={job} timezone={timezone} />
          ) : job.state === 'cancelled' ? (
            <Empty title="Closed before it started">{job.result ?? 'It was never tried.'}</Empty>
          ) : (
            <Empty title="Not started yet">
              A background worker picks it up, usually within a second.
            </Empty>
          )}
        </Panel>
        <Panel title="Details">
          <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-1.5 px-4 pb-4 sm:px-5 sm:pb-5">
            {facts.map(([name, value]) => (
              <Fragment key={name}>
                <dt className="text-muted">{name}</dt>
                <dd className="min-w-0 break-words">{value}</dd>
              </Fragment>
            ))}
          </dl>
        </Panel>
        {job.content !== null && job.content !== undefined && (
          <Panel title="What was received" className="lg:col-span-2">
            <p className="px-4 pb-2.5 text-muted sm:px-5">
              Only the parts AXIS uses. Names, addresses and phone numbers of people are left out.
            </p>
            <pre
              tabIndex={0}
              role="region"
              aria-label="Received content"
              className="mx-4 mb-4 max-h-96 overflow-auto rounded-control border border-line bg-canvas px-3.5 py-3 font-mono text-[12.5px] leading-relaxed break-words whitespace-pre-wrap sm:mx-5 sm:mb-5"
            >
              {JSON.stringify(job.content, null, 2)}
            </pre>
          </Panel>
        )}
      </div>
      {closing && <CloseDialog job={job} onClose={() => setClosing(false)} />}
    </div>
  );
}

const MARKS = { ok: 'bg-positive', bad: 'bg-negative', open: 'bg-info' } as const;

/** Tries in the order they were made, with the pause before each. */
function Attempts({ job, timezone }: { job: Job; timezone: string }) {
  const end =
    job.state === 'retrying'
      ? job.nextInSeconds
        ? `Next try in about ${job.nextInSeconds} seconds.`
        : 'The next try is due now.'
      : job.state === 'dead'
        ? `Stopped after ${plural(job.tries, 'try', 'tries')}. It will not try again by itself.`
        : job.state === 'failed'
          ? 'Stopped at once, because waiting cannot repair this.'
          : job.state === 'queued'
            ? 'Waiting for a worker to try again.'
            : job.state === 'cancelled'
              ? (job.result ?? 'Closed.')
              : null;
  return (
    <ol className="px-4 pb-5 sm:px-5">
      {job.attempts.map((attempt, i) => {
        const before = job.attempts[i - 1];
        const pause = before
          ? new Date(attempt.at).getTime() - new Date(before.at).getTime() - (before.ms ?? 0)
          : 0;
        const mark = attempt.ok ? 'ok' : attempt.ok === false ? 'bad' : 'open';
        return (
          <li key={i} className="relative border-l border-rule pb-4 pl-5 last:pb-0">
            {pause > 0 && <p className="pb-3 text-[13px] text-muted">Waited {span(pause)}</p>}
            <div className="relative">
              <span
                aria-hidden
                className={`absolute top-1.5 -left-[25.5px] size-2.5 rounded-full ring-3 ring-panel ${MARKS[mark]}`}
              />
              <p className="font-medium">
                Try {i + 1}:{' '}
                {attempt.ok
                  ? 'done'
                  : attempt.category
                    ? PROBLEM_NAMES[attempt.category].toLowerCase()
                    : 'running'}
              </p>
              <p className="break-words text-muted">
                {attempt.message ?? (attempt.ok ? job.result : null)}
              </p>
              <p className="text-[13px] text-muted tabular-nums">
                {clock(attempt.at, timezone, true)}
                {attempt.ms !== null && `, took ${span(attempt.ms)}`}
              </p>
            </div>
          </li>
        );
      })}
      {end && (
        <li className="relative border-l border-dashed border-rule pt-4 pl-5 text-muted">{end}</li>
      )}
    </ol>
  );
}

function CloseDialog({ job, onClose }: { job: Job; onClose: () => void }) {
  const { api } = useWorkspace();
  const close = useCommand({
    path: `${api}/activity/${job.id}/close`,
    onSuccess: () => {
      announce('Job closed');
      onClose();
    },
  });
  return (
    <Modal title="Close this job?" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          close.mutate({ tries: job.tries });
        }}
      >
        <p>
          It will not be tried again and leaves the attention list. What it was about stays undone.
        </p>
        <FormError error={close.error} />
        <Actions submit="Close job" busy={close.isPending} onCancel={onClose} back="Keep it" />
      </form>
    </Modal>
  );
}
