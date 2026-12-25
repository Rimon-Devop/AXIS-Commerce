import type { ClientSession, Types } from 'mongoose';
import { MAX_ATTEMPTS, type JobType } from '@axis/commerce-domain';
import type { JobDoc } from '../db/models';
import type { WorkspaceScope } from '../db/scope';

export interface NewJob {
  type: JobType;
  /** Names one logical piece of work. A second job with the same key is never made. */
  key: string;
  title: string;
  subjectId?: unknown;
  integrationId?: unknown;
}

/** Adds work in the transaction of the change that needs it, so neither exists alone. */
export async function enqueue(
  scope: WorkspaceScope,
  tx: ClientSession,
  job: NewJob,
): Promise<Types.ObjectId> {
  const same = await scope.findOne('Job', { key: job.key }, tx);
  if (same) return same._id;
  const [id] = await scope.insert(
    'Job',
    [
      {
        ...job,
        correlationId: scope.actor.requestId,
        at: scope.eventTime(),
        limit: MAX_ATTEMPTS,
        dueAt: new Date(),
      },
    ],
    tx,
  );
  return id as Types.ObjectId;
}

/**
 * Closes stopped or waiting jobs that no longer matter. A running one is never
 * touched, because its worker may be in the middle of something.
 */
export async function cancelJobs(
  scope: WorkspaceScope,
  tx: ClientSession,
  jobs: JobDoc[],
  result: string,
): Promise<void> {
  for (const job of jobs) {
    await scope.update(
      'Job',
      { _id: job._id, claim: job.claim, state: job.state },
      { $set: { state: 'cancelled', result, dueAt: null } },
      tx,
    );
  }
}

/** One alert per key. Nothing leaves AXIS: there is no email or text message. */
export async function notify(
  scope: WorkspaceScope,
  tx: ClientSession,
  alert: {
    key: string;
    severity: 'critical' | 'warning' | 'info';
    title: string;
    body: string;
    audience: 'activity:read' | 'inventory:read' | 'reports:read';
    target: { kind: 'job' | 'inventory' | 'summary'; id: string };
    storeId?: unknown;
  },
): Promise<void> {
  if (await scope.findOne('Notification', { key: alert.key }, tx)) return;
  await scope.insert('Notification', [{ ...alert, at: scope.eventTime() }], tx);
}
