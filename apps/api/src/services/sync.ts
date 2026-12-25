import mongoose, { type ClientSession } from 'mongoose';
import { audit, transact } from '../db/command';
import type { IntegrationDoc } from '../db/models';
import type { WorkspaceScope } from '../db/scope';
import { HttpError } from '../http/errors';
import type { Finish, Handler, JobContext } from '../worker/engine';
import { JobError } from '../woocommerce/errors';
import { reduceOrder } from '../woocommerce/normalize';
import { createReader } from '../woocommerce/reader';
import { simulatedShop } from '../woocommerce/simulator';
import { cancelJobs, enqueue } from './jobs';
import { applyOrder, applyProducts, requireShop } from './source-orders';

const { trusted } = mongoose;
/** Read again on every sync, for changes that were saved a little late. */
const OVERLAP = 10 * 60_000;
/** Stops a list that never ends. The next sync carries on from the cursor. */
const MAX_PAGES = 200;
const MAX_ISSUES = 20;
/** Where a first sync starts when nothing was ever read. */
const BEGINNING = new Date('2000-01-01T00:00:00Z');

export const readerFor = (scope: WorkspaceScope, integration: IntegrationDoc, tries = 1) =>
  createReader(simulatedShop(scope, integration, tries));

/** Opens the one sync a shop may have at a time. */
export async function startSync(
  scope: WorkspaceScope,
  tx: ClientSession,
  integration: IntegrationDoc,
): Promise<string> {
  if (integration.openJobId) {
    throw new HttpError(
      409,
      'ALREADY_RUNNING',
      'A sync of this shop is already waiting or running.',
    );
  }
  if (integration.state === 'paused') {
    throw new HttpError(409, 'PAUSED', 'Resume this integration before syncing.');
  }
  const runId = new mongoose.Types.ObjectId();
  const jobId = await enqueue(scope, tx, {
    type: 'sync',
    key: `sync:${String(runId)}`,
    title: `Sync with ${integration.name}`,
    subjectId: runId,
    integrationId: integration._id,
  });
  await scope.insert(
    'SyncRun',
    [
      {
        _id: runId,
        integrationId: integration._id,
        jobId,
        state: 'running',
        startedBy: scope.actor.name,
        startedAt: scope.eventTime(),
      },
    ],
    tx,
  );
  // The version is not raised: nothing a person can edit has changed.
  await scope.update('Integration', { _id: integration._id }, { $set: { openJobId: jobId } }, tx);
  return String(jobId);
}

async function pullProducts(context: JobContext, payloads: unknown[]) {
  const { scope, job } = context;
  await transact(async (tx) => {
    await context.keep(tx);
    await applyProducts(scope, tx, await requireShop(scope, job.integrationId, tx), payloads);
  });
}

/** Saves one page and, in the same transaction, how far the reading has come. */
async function savePage(context: JobContext, orders: unknown[], cursorAt: Date | null) {
  const { scope, job } = context;
  await transact(async (tx) => {
    await context.keep(tx);
    const shop = await requireShop(scope, job.integrationId, tx);
    const run = await scope.findOne('SyncRun', { _id: job.subjectId }, tx);
    const counts = { created: 0, updated: 0, unchanged: 0, stale: 0, rejected: 0 };
    const issues = [...(run?.issues ?? [])];
    for (const payload of orders) {
      try {
        counts[await applyOrder(scope, tx, shop, payload, true)] += 1;
      } catch (error) {
        // One unusable order must not hold up the rest.
        if (!(error instanceof JobError)) throw error;
        counts.rejected += 1;
        const { number } = reduceOrder(payload);
        const text = `Order ${typeof number === 'string' ? number.slice(0, 40) : '?'}: ${error.message}`;
        if (issues.length < MAX_ISSUES && !issues.includes(text)) issues.push(text);
      }
    }
    await scope.update(
      'SyncRun',
      { _id: job.subjectId },
      {
        $set: { issues },
        $inc: {
          pages: 1,
          seen: orders.length,
          created: counts.created,
          updated: counts.updated,
          unchanged: counts.unchanged + counts.stale,
          rejected: counts.rejected,
        },
      },
      tx,
    );
    const before = shop.integration.cursorAt;
    if (cursorAt && (!before || cursorAt > before)) {
      await scope.update('Integration', { _id: shop.integration._id }, { $set: { cursorAt } }, tx);
    }
  });
}

const modifiedOf = (payload: unknown): Date | null => {
  const text = (payload as { date_modified_gmt?: unknown } | null)?.date_modified_gmt;
  const date = new Date(typeof text === 'string' ? `${text}Z` : NaN);
  return Number.isNaN(date.getTime()) ? null : date;
};

async function run(context: JobContext): Promise<Finish> {
  const { scope, job, tries } = context;
  const { integration } = await requireShop(scope, job.integrationId);
  const reader = readerFor(scope, integration, tries);
  // Products first, so new orders find what they are about.
  await pullProducts(context, await reader.products());

  let after = new Date((integration.cursorAt ?? BEGINNING).getTime() - OVERLAP);
  let page = 1;
  for (let n = 0; ; n += 1) {
    if (n >= MAX_PAGES) throw new JobError('invalid', 'The list of orders does not end.');
    const { orders, more } = await reader.orders(after, page);
    const last = modifiedOf(orders.at(-1));
    // Without a date the order cannot be placed in time, and the cursor must not move.
    if (more && !last) throw new JobError('invalid', 'The orders are not in the expected format.');
    await savePage(context, orders, last);
    if (!more || !last) break;
    // Page numbers shift when an order changes meanwhile, so the next page starts
    // from the last change instead. Only a full page of one second needs a number.
    const next = new Date(last.getTime() - 1000);
    if (next > after) {
      after = next;
      page = 1;
    } else page += 1;
  }

  return async (tx) => {
    const endedAt = scope.eventTime();
    const done = await scope.update(
      'SyncRun',
      { _id: job.subjectId },
      { $set: { state: 'succeeded', endedAt } },
      tx,
    );
    await scope.update(
      'Integration',
      { _id: integration._id },
      { $set: { openJobId: null, problem: null } },
      tx,
    );
    await scope.update(
      'Store',
      { _id: integration.storeId },
      { $set: { lastSyncAt: endedAt } },
      tx,
    );
    // What an earlier sync missed has now been read.
    const older = await scope.find(
      'Job',
      {
        integrationId: integration._id,
        type: 'sync',
        state: trusted({ $in: ['failed', 'dead'] }),
      },
      { tx },
    );
    await cancelJobs(scope, tx, older, 'Closed, because a later sync succeeded.');
    const { created = 0, updated = 0, rejected = 0 } = done ?? {};
    return `${created} new, ${updated} updated${rejected ? `, ${rejected} refused` : ''}`;
  };
}

export const syncHandler: Handler = {
  run,
  async failed({ scope, job }, tx, { category, message, stopped }) {
    const at = scope.eventTime();
    await scope.update(
      'Integration',
      { _id: job.integrationId },
      { $set: { problem: { category, message, at }, ...(stopped ? { openJobId: null } : {}) } },
      tx,
    );
    if (!stopped) return;
    await scope.update(
      'SyncRun',
      { _id: job.subjectId },
      { $set: { state: 'failed', endedAt: at } },
      tx,
    );
  },
};

/** Puts a stopped sync back to work, unless another one is open. */
export async function reopenSync(
  scope: WorkspaceScope,
  tx: ClientSession,
  job: { _id: unknown; integrationId?: unknown; subjectId?: unknown },
): Promise<void> {
  const free = await scope.update(
    'Integration',
    { _id: job.integrationId, openJobId: null, state: 'active' },
    { $set: { openJobId: job._id } },
    tx,
  );
  if (!free) {
    throw new HttpError(
      409,
      'ALREADY_RUNNING',
      'This shop is paused, or another sync of it is waiting or running.',
    );
  }
  await scope.update(
    'SyncRun',
    { _id: job.subjectId },
    { $set: { state: 'running', endedAt: null } },
    tx,
  );
}

export async function recordSync(
  scope: WorkspaceScope,
  tx: ClientSession,
  integration: IntegrationDoc,
): Promise<void> {
  await audit(scope, tx, {
    action: 'integration.synced',
    resourceType: 'integration',
    resourceId: integration._id,
    summary: 'Sync started by hand',
  });
}
