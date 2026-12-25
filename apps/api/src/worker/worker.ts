import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { transact } from '../db/command';
import {
  Automation,
  Integration,
  JobModel,
  WorkerModel,
  WorkspaceModel,
  type IntegrationDoc,
  type WorkspaceDoc,
} from '../db/models';
import { systemScope } from '../db/scope';
import { logger } from '../logger';
import { lowStockHandler, planSummary, summaryHandler } from '../services/automations';
import { dispatchDue } from '../services/dispatch';
import { importHandler } from '../services/imports';
import { webhookHandler } from '../services/integrations';
import { startSync, syncHandler } from '../services/sync';
import { claim, recoverLost, runJob, type Handlers } from './engine';

const { trusted } = mongoose;
export const HANDLERS: Handlers = {
  webhook: webhookHandler,
  sync: syncHandler,
  import: importHandler,
  lowStock: lowStockHandler,
  summary: summaryHandler,
};

/** Starts automatic syncs that are due. The next one is planned in the same step. */
async function planSyncs(): Promise<void> {
  const due = { state: 'active' as const, nextSyncAt: trusted({ $lte: new Date() }) };
  for (const integration of await Integration.find(due).limit(50).lean<IntegrationDoc[]>()) {
    const workspace = await WorkspaceModel.findById(integration.workspaceId).lean<WorkspaceDoc>();
    if (!workspace) continue;
    const scope = systemScope(workspace, 'Schedule', randomUUID());
    await transact(async (tx) => {
      const nextSyncAt = new Date(Date.now() + integration.everyMinutes * 60_000);
      const mine = await scope.update(
        'Integration',
        { _id: integration._id, nextSyncAt: integration.nextSyncAt },
        { $set: { nextSyncAt } },
        tx,
      );
      // One that is still open simply covers this turn too.
      if (mine && !mine.openJobId) await startSync(scope, tx, mine);
    });
  }
}

/** Asks for the summary of the last finished day where it is switched on. */
async function planSummaries(): Promise<void> {
  const wanted = await Automation.find({ dailySummary: true }).select('workspaceId').lean();
  const done = await JobModel.find({ type: 'summary' }).select('workspaceId key').lean();
  const workspaces = await WorkspaceModel.find({
    _id: trusted({ $in: wanted.map((item) => item.workspaceId) }),
  }).lean<WorkspaceDoc[]>();
  for (const workspace of workspaces) {
    // The clock of demo data stands still, so one summary is all there will be.
    const has = done.some((job) => job.workspaceId.equals(workspace._id));
    if (workspace.referenceAt && has) continue;
    const scope = systemScope(workspace, 'Schedule', randomUUID());
    await transact((tx) => planSummary(scope, tx));
  }
}

/** Plans what is due by the clock. Safe to run in several workers at once. */
export async function plan(): Promise<void> {
  await recoverLost(HANDLERS);
  await planSyncs();
  await planSummaries();
  await dispatchDue();
}

/** Runs everything that is due now, one after another. Returns how many jobs ran. */
export async function runDue(workerId = 'direct'): Promise<number> {
  let count = 0;
  for (;;) {
    const context = await claim(workerId);
    if (!context) return count;
    await runJob(HANDLERS, context);
    count += 1;
  }
}

export interface Worker {
  /** Takes no new job, waits for the running ones, and says goodbye. */
  stop: () => Promise<void>;
}

export function startWorker({ concurrency = 4, poll = 1000, planEvery = 5000 } = {}): Worker {
  const workerId = randomUUID();
  const running = new Set<Promise<void>>();
  let stopping = false;
  let wake: () => void = () => undefined;
  const report = (error: unknown) => logger.error({ err: error, workerId }, 'Worker problem');
  const sleep = (ms: number) =>
    new Promise<void>((done) => {
      const timer = setTimeout(done, ms);
      wake = () => {
        clearTimeout(timer);
        done();
      };
    });
  const seen = (stoppedAt: Date | null = null) =>
    WorkerModel.updateOne({ workerId }, { seenAt: new Date(), stoppedAt }, { upsert: true });

  async function takeJobs(): Promise<void> {
    while (!stopping) {
      const context = running.size < concurrency ? await claim(workerId).catch(report) : null;
      if (!context) {
        await sleep(poll);
        continue;
      }
      const job = runJob(HANDLERS, context)
        .catch(report)
        .finally(() => {
          running.delete(job);
          wake();
        });
      running.add(job);
    }
  }
  async function keepPlans(): Promise<void> {
    while (!stopping) {
      await seen().catch(report);
      await plan().catch(report);
      const until = Date.now() + planEvery;
      while (!stopping && Date.now() < until) {
        await new Promise((done) => setTimeout(done, 100));
      }
    }
  }
  const loops = [takeJobs(), keepPlans()];
  return {
    stop: async () => {
      stopping = true;
      wake();
      await Promise.all(loops);
      await Promise.all(running);
      await seen(new Date()).catch(report);
    },
  };
}
