import mongoose, { type ClientSession } from 'mongoose';
import { afterFailure, type ErrorCategory } from '@axis/commerce-domain';
import { duplicateOf, transact } from '../db/command';
import { JobModel, WorkspaceModel, type JobDoc, type WorkspaceDoc } from '../db/models';
import { systemScope, type WorkspaceScope } from '../db/scope';
import { HttpError } from '../http/errors';
import { logger } from '../logger';
import { notify } from '../services/jobs';
import { JobError } from '../woocommerce/errors';

const { trusted } = mongoose;
/** A job whose worker went silent for this long is taken up by another one. */
export const LEASE = 60_000;

export interface JobContext {
  scope: WorkspaceScope;
  job: JobDoc;
  /** This try, counted from 1. */
  tries: number;
  /**
   * Must be called in every transaction of a job in several steps. It renews
   * the lease, and stops a worker that has lost the job from saving anything.
   */
  keep: (tx: ClientSession) => Promise<void>;
}
/** The last step, saved together with the end of the job. Returns what came of it. */
export type Finish = (tx: ClientSession) => Promise<string>;
export interface Handler {
  run: (context: JobContext) => Promise<Finish>;
  /** After every failed try. `stopped` means no further automatic try follows. */
  failed?: (
    context: JobContext,
    tx: ClientSession,
    failure: { category: ErrorCategory; message: string; stopped: boolean },
  ) => Promise<void>;
}
export type Handlers = Record<JobDoc['type'], Handler>;

class LeaseLost extends Error {}

const lease = () => new Date(Date.now() + LEASE);
const isDue = () => ({
  state: trusted({ $in: ['queued' as const, 'retrying' as const] }),
  dueAt: trusted({ $lte: new Date() }),
});
const isLost = () => ({ state: 'running' as const, leaseUntil: trusted({ $lte: new Date() }) });

async function scopeOf(job: JobDoc): Promise<WorkspaceScope | null> {
  const workspace = await WorkspaceModel.findById(job.workspaceId).lean<WorkspaceDoc>();
  return workspace && systemScope(workspace, 'Background worker', job.correlationId);
}

/** Two shops never wait for each other, but one shop's jobs run one after another. */
async function busyShops(): Promise<string[]> {
  const running = await JobModel.find({
    state: 'running',
    integrationId: trusted({ $ne: null }),
    leaseUntil: trusted({ $gt: new Date() }),
  })
    .select('integrationId')
    .lean();
  return running.map((job) => String(job.integrationId));
}

/** Takes one job. The state in the filter lets exactly one worker succeed. */
export async function claim(workerId: string): Promise<JobContext | null> {
  const waiting = await JobModel.find(isDue())
    .sort({ dueAt: 1, _id: 1 })
    .limit(50)
    .lean<JobDoc[]>();
  if (!waiting.length) return null;
  const busy = await busyShops();
  const tried = new Set<string>();
  for (const candidate of waiting) {
    const shop = candidate.integrationId ? String(candidate.integrationId) : null;
    if (shop && (busy.includes(shop) || tried.has(shop))) continue;
    if (shop) tried.add(shop);
    const scope = await scopeOf(candidate);
    if (!scope) continue;
    const job = await transact((tx) =>
      scope.update(
        'Job',
        { _id: candidate._id, claim: candidate.claim, ...isDue() },
        {
          $set: {
            state: 'running',
            dueAt: null,
            leaseUntil: lease(),
            workerId,
            attempts: [...candidate.attempts, { at: scope.eventTime() }],
          },
          $inc: { claim: 1 },
        },
        tx,
      ),
    );
    if (job) return describe(scope, job);
  }
  return null;
}

function describe(scope: WorkspaceScope, job: JobDoc): JobContext {
  return {
    scope,
    job,
    tries: job.attempts.length,
    keep: async (tx) => {
      const kept = await scope.update(
        'Job',
        { _id: job._id, claim: job.claim, state: 'running' },
        { $set: { leaseUntil: lease() } },
        tx,
      );
      if (!kept) throw new LeaseLost();
    },
  };
}

/** Anything not made for people becomes a short, safe text. The log has the rest. */
function explain(
  error: unknown,
  job: JobDoc,
): { category: ErrorCategory; message: string; wait: number } {
  if (error instanceof JobError) {
    return { category: error.category, message: error.message, wait: error.wait };
  }
  const clash = error instanceof HttpError || Object.keys(duplicateOf(error)).length > 0;
  if (clash) {
    const message = 'Something else changed the same record. It will be tried again.';
    return { category: 'conflict', message, wait: 0 };
  }
  logger.error(
    { correlationId: job.correlationId, jobId: String(job._id), err: error },
    'Job failed',
  );
  return {
    category: 'internal',
    message: 'Something went wrong inside AXIS. The server log has the details.',
    wait: 0,
  };
}

/** Ends a try that did not work, and decides what follows. */
async function settleFailure(
  handlers: Handlers,
  context: JobContext,
  failure: { category: ErrorCategory; message: string; wait: number },
  ms: number | null,
): Promise<void> {
  const { scope, job, tries } = context;
  const { category, message, wait } = failure;
  const step = afterFailure(tries, job.limit, category, Math.random(), wait);
  const attempts = job.attempts.map((attempt, i) =>
    i === tries - 1 ? { ...attempt, ok: false, ms, category, message } : attempt,
  );
  const stopped = step.state !== 'retrying';
  await transact(async (tx) => {
    const settled = await scope.update(
      'Job',
      { _id: job._id, claim: job.claim, state: 'running' },
      {
        $set: {
          state: step.state,
          attempts,
          result: message,
          leaseUntil: null,
          workerId: null,
          dueAt: step.state === 'retrying' ? new Date(Date.now() + step.delay) : null,
        },
      },
      tx,
    );
    // Another worker already took over. What it found counts.
    if (!settled) return;
    await handlers[job.type].failed?.(context, tx, { category, message, stopped });
    if (!stopped) return;
    await notify(scope, tx, {
      key: `job:${String(job._id)}`,
      severity: 'critical',
      title: `${job.title} stopped`,
      body: step.state === 'dead' ? `${message} All ${tries} tries failed.` : message,
      audience: 'activity:read',
      target: { kind: 'job', id: String(job._id) },
    });
  });
}

export async function runJob(handlers: Handlers, context: JobContext): Promise<void> {
  const { scope, job, tries } = context;
  const started = performance.now();
  const took = () => Math.round(performance.now() - started);
  const log = { correlationId: job.correlationId, jobId: String(job._id), type: job.type, tries };
  const renew = setInterval(() => {
    transact((tx) => context.keep(tx)).catch(() => undefined);
  }, LEASE / 3);
  try {
    const finish = await handlers[job.type].run(context);
    await transact(async (tx) => {
      await context.keep(tx);
      const result = await finish(tx);
      const attempts = job.attempts.map((attempt, i) =>
        i === tries - 1 ? { ...attempt, ok: true, ms: took() } : attempt,
      );
      await scope.update(
        'Job',
        { _id: job._id },
        { $set: { state: 'succeeded', attempts, result, leaseUntil: null, workerId: null } },
        tx,
      );
    });
    logger.info({ ...log, ms: took() }, 'Job done');
  } catch (error) {
    if (error instanceof LeaseLost) {
      logger.warn(log, 'Job was taken over by another worker');
      return;
    }
    const failure = explain(error, job);
    logger.warn({ ...log, ms: took(), category: failure.category }, 'Job try failed');
    await settleFailure(handlers, context, failure, took());
  } finally {
    clearInterval(renew);
  }
}

/** Finds jobs whose worker stopped in the middle. The lost try counts as a try. */
export async function recoverLost(handlers: Handlers): Promise<number> {
  const lost = await JobModel.find(isLost()).limit(50).lean<JobDoc[]>();
  for (const candidate of lost) {
    const scope = await scopeOf(candidate);
    if (!scope) continue;
    // Raising the claim first shuts out the old worker, should it wake up.
    const job = await transact((tx) =>
      scope.update(
        'Job',
        { _id: candidate._id, claim: candidate.claim, ...isLost() },
        { $set: { leaseUntil: lease() }, $inc: { claim: 1 } },
        tx,
      ),
    );
    if (!job) continue;
    const message = 'The worker stopped in the middle of this try.';
    const failure = { category: 'interrupted' as const, message, wait: 0 };
    await settleFailure(handlers, describe(scope, job), failure, null);
  }
  return lost.length;
}
