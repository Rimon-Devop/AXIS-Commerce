import mongoose from 'mongoose';
import {
  blockReason,
  MAX_ATTEMPTS,
  retryDelay,
  type Behaviour,
  type DeliveryState,
} from '@axis/commerce-domain';
import { transact } from '../db/command';
import { EventDelivery, WorkspaceModel, type WorkspaceDoc } from '../db/models';
import { systemScope, type WorkspaceScope } from '../db/scope';

const { trusted } = mongoose;
/** A try that was interrupted is taken up again after this. */
const LEASE = 60_000;

/**
 * Stands in for an advertising provider. It is a function inside AXIS and
 * opens no connection. A real adapter would replace exactly this.
 */
export function simulate(behaviour: Behaviour, earlierTries: number) {
  const ok = behaviour === 'accept' || (behaviour === 'failOnce' && earlierTries > 0);
  return { ok, answer: ok ? 'Accepted by the simulator' : 'Timed out (simulated)' };
}

const due = () => ({ state: 'queued' as const, dueAt: trusted({ $lte: new Date() }) });

/**
 * One try: claim, send, settle. Claim and settle are separate short
 * transactions, so a real provider could take its time in between.
 */
async function attempt(scope: WorkspaceScope, id: unknown): Promise<void> {
  const claimed = await transact((tx) =>
    scope.update(
      'EventDelivery',
      { _id: id, ...due() },
      { $set: { dueAt: new Date(Date.now() + LEASE) }, $inc: { claim: 1 } },
      tx,
    ),
  );
  if (!claimed) return;
  const [source, event] = await Promise.all([
    scope.findOne('TrackingSource', { _id: claimed.sourceId }),
    scope.findOne('TrackingEvent', { _id: claimed.trackingEventId }),
  ]);
  if (!source || !event) return;
  // The rules may have changed while it waited.
  const reason = blockReason(source, event);
  const tries = claimed.attempts.length;
  const settle = (fields: Record<string, unknown> & { state: DeliveryState }) =>
    transact((tx) =>
      scope.update(
        'EventDelivery',
        // Nothing happens if consent was withdrawn or another worker took over.
        { _id: id, state: 'queued', claim: claimed.claim },
        { $set: { dueAt: null, ...fields } },
        tx,
      ),
    );
  if (reason) {
    await settle({ state: 'blocked', reason });
    return;
  }
  const { ok, answer } = simulate(source.behaviour, tries);
  const attempts = [...claimed.attempts, { at: scope.eventTime(), ok, answer }];
  if (ok) await settle({ state: 'delivered', attempts });
  else if (tries + 1 >= MAX_ATTEMPTS) await settle({ state: 'failed', attempts });
  else {
    const dueAt = new Date(Date.now() + retryDelay(tries + 1, Math.random()));
    await settle({ state: 'queued', attempts, dueAt });
  }
}

/** Sends what is due in one workspace, for example everything of one visit. */
export async function dispatch(scope: WorkspaceScope, filter: Record<string, unknown>) {
  const waiting = await scope.find(
    'EventDelivery',
    { ...filter, ...due() },
    { sort: { dueAt: 1 }, limit: 100 },
  );
  for (const { _id } of waiting) await attempt(scope, _id);
}

/** Sends what is due anywhere. Called on a timer, so retries need nobody watching. */
export async function dispatchDue(): Promise<number> {
  const waiting = await EventDelivery.find(due()).sort({ dueAt: 1 }).limit(200).lean();
  const ids = trusted({ $in: waiting.map((delivery) => delivery.workspaceId) });
  const workspaces = await WorkspaceModel.find({ _id: ids }).lean<WorkspaceDoc[]>();
  for (const workspace of workspaces) {
    const scope = systemScope(workspace, 'Dispatcher', 'dispatcher');
    for (const delivery of waiting) {
      if (delivery.workspaceId.equals(workspace._id)) await attempt(scope, delivery._id);
    }
  }
  return waiting.length;
}

/** Runs in the API process until Phase 6 brings a worker. Stops with the process. */
export function startDispatcher(onError: (error: unknown) => void): void {
  setInterval(() => void dispatchDue().catch(onError), 5000).unref();
}
