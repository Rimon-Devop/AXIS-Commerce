import type { ClientSession, PipelineStage } from 'mongoose';
import { canRetryJob } from '@axis/commerce-domain';
import type { Job, JobRow, Jobs, JobsQuery } from '@axis/contracts';
import { audit, runOnce, stale } from '../db/command';
import { WorkerModel, type JobDoc } from '../db/models';
import type { WorkspaceScope } from '../db/scope';
import { HttpError, notFound } from '../http/errors';
import { withoutPerson, type Reduced } from '../woocommerce/normalize';
import { STOPPED, WAITING } from './integrations';
import { cancelJobs } from './jobs';
import { afterCursor, encodeCursor, oid } from './shared';
import { reopenSync } from './sync';

const SHOWN = {
  attention: STOPPED,
  waiting: WAITING,
  done: ['succeeded', 'cancelled'],
} as const;
/** A worker reports every few seconds. Silence for this long means that it is gone. */
const SILENT = 30_000;

function row(job: JobDoc): JobRow {
  return {
    id: String(job._id),
    type: job.type,
    title: job.title,
    state: job.state,
    at: job.at.toISOString(),
    tries: job.attempts.length,
    result: job.result ?? null,
    nextInSeconds:
      job.state === 'retrying' && job.dueAt
        ? Math.max(0, Math.ceil((job.dueAt.getTime() - Date.now()) / 1000))
        : null,
  };
}

async function workerState(): Promise<Jobs['worker']> {
  const last = await WorkerModel.findOne().sort({ seenAt: -1 }).lean();
  if (!last) return null;
  const silent = Date.now() - last.seenAt.getTime();
  return {
    seenSecondsAgo: Math.max(0, Math.round(silent / 1000)),
    running: !last.stoppedAt && silent < SILENT,
  };
}

export async function listJobs(scope: WorkspaceScope, query: JobsQuery): Promise<Jobs> {
  const base = {
    ...(query.type ? { type: query.type } : {}),
    ...(query.integration ? { integrationId: oid(query.integration) } : {}),
  };
  const shown = query.show ? { state: { $in: SHOWN[query.show] } } : {};
  const [found, states, worker] = await Promise.all([
    scope.aggregate<JobDoc>('Job', { ...base, ...shown }, [
      ...afterCursor(query.cursor, 'at'),
      { $sort: { at: -1, _id: -1 } },
      { $limit: query.limit + 1 },
    ] as PipelineStage[]),
    scope.aggregate<{ _id: string; n: number }>('Job', base, [
      { $group: { _id: '$state', n: { $sum: 1 } } },
    ]),
    workerState(),
  ]);
  const items = found.slice(0, query.limit);
  const last = items.at(-1);
  const count = (group: readonly string[]) =>
    states.filter((state) => group.includes(state._id)).reduce((sum, { n }) => sum + n, 0);
  return {
    items: items.map(row),
    nextCursor: last && found.length > query.limit ? encodeCursor(last.at, last._id) : null,
    counts: {
      attention: count(SHOWN.attention),
      waiting: count(SHOWN.waiting),
      done: count(SHOWN.done),
    },
    worker,
  };
}

async function linkOf(scope: WorkspaceScope, job: JobDoc): Promise<Job['link']> {
  if (job.integrationId) return { kind: 'integration', id: String(job.integrationId), store: null };
  if (job.type === 'import') return { kind: 'import', id: String(job.subjectId), store: null };
  if (job.type === 'summary') {
    return { kind: 'summary', id: job.key.slice('summary:'.length), store: null };
  }
  const balance = await scope.findOne('InventoryBalance', { _id: job.subjectId });
  const variant = balance && (await scope.findOne('Variant', { _id: balance.variantId }));
  const store = variant && (await scope.findOne('Store', { _id: variant.storeId }));
  return variant ? { kind: 'inventory', id: variant.sku, store: store?.slug ?? null } : null;
}

export async function getJob(scope: WorkspaceScope, id: string): Promise<Job> {
  const job = await scope.findOne('Job', { _id: id });
  if (!job) throw notFound('Job not found.');
  const message =
    job.type === 'webhook' ? await scope.findOne('InboxMessage', { _id: job.subjectId }) : null;
  const allowed = scope.permissions.has('activity:retry');
  const stopped = STOPPED.includes(job.state);
  return {
    ...row(job),
    correlationId: job.correlationId,
    attempts: job.attempts.map((attempt) => ({
      at: attempt.at.toISOString(),
      ok: attempt.ok ?? null,
      ms: attempt.ms ?? null,
      category: attempt.category ?? null,
      message: attempt.message ?? null,
    })),
    limit: job.limit,
    canRetry: allowed && canRetryJob(job.state, job.attempts.length),
    canClose: allowed && stopped,
    link: await linkOf(scope, job),
    // Names and addresses of people are never shown here, processed or not.
    content: message ? withoutPerson(message.payload as Reduced) : null,
  };
}

const notStopped = () =>
  new HttpError(409, 'INVALID_TRANSITION', 'Only a stopped job can be tried again or closed.');

async function requireStopped(scope: WorkspaceScope, tx: ClientSession, id: string, tries: number) {
  const job = await scope.findOne('Job', { _id: id }, tx);
  if (!job) throw notFound('Job not found.');
  if (job.attempts.length !== tries) throw stale();
  if (!STOPPED.includes(job.state)) throw notStopped();
  return job;
}

/** Adds one try to a stopped job. The worker takes it from there. */
export async function retryJob(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: { tries: number },
): Promise<string> {
  return runOnce(scope, key, `job.retry:${id}`, input, async (tx) => {
    const job = await requireStopped(scope, tx, id, input.tries);
    if (!canRetryJob(job.state, input.tries)) {
      throw new HttpError(409, 'TOO_MANY', 'This job has used all its tries. Close it instead.');
    }
    if (job.type === 'sync') await reopenSync(scope, tx, job);
    if (job.type === 'webhook') {
      const waiting = { $set: { outcome: 'waiting' } };
      await scope.update('InboxMessage', { _id: job.subjectId }, waiting, tx);
    }
    if (job.type === 'import') {
      await scope.update('ImportRun', { _id: job.subjectId }, { $set: { state: 'running' } }, tx);
    }
    await scope.update(
      'Job',
      { _id: job._id, claim: job.claim },
      { $set: { state: 'queued', limit: input.tries + 1, dueAt: new Date() } },
      tx,
    );
    await audit(scope, tx, {
      action: 'job.retried',
      resourceType: 'job',
      resourceId: job._id,
      summary: `${job.title}: tried again`,
    });
    return id;
  });
}

/** Takes a stopped job off the list for good. What it was about stays undone. */
export async function closeJob(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: { tries: number },
): Promise<string> {
  return runOnce(scope, key, `job.close:${id}`, input, async (tx) => {
    const job = await requireStopped(scope, tx, id, input.tries);
    await cancelJobs(scope, tx, [job], `Closed by ${scope.actor.name}. ${job.result ?? ''}`.trim());
    // Nothing will use the content again, so the people in it are forgotten.
    if (job.type === 'webhook') {
      const message = await scope.findOne('InboxMessage', { _id: job.subjectId }, tx);
      if (message) {
        const payload = withoutPerson(message.payload as Reduced);
        await scope.update('InboxMessage', { _id: message._id }, { $set: { payload } }, tx);
      }
    }
    if (job.type === 'import') {
      await scope.update('ImportRun', { _id: job.subjectId }, { $set: { orders: [] } }, tx);
    }
    await audit(scope, tx, {
      action: 'job.closed',
      resourceType: 'job',
      resourceId: job._id,
      summary: `${job.title}: closed without another try`,
    });
    return id;
  });
}
