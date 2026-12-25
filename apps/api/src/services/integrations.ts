import mongoose from 'mongoose';
import { STALE_SYNC_HOURS } from '@axis/commerce-domain';
import type { Integration, Integrations, TestResult, UpdateIntegration } from '@axis/contracts';
import { audit, runOnce, stale } from '../db/command';
import type { IntegrationDoc, StoreDoc } from '../db/models';
import type { WorkspaceScope } from '../db/scope';
import { notFound } from '../http/errors';
import type { Handler } from '../worker/engine';
import { JobError } from '../woocommerce/errors';
import { withoutPerson, type Reduced } from '../woocommerce/normalize';
import { cancelJobs } from './jobs';
import { applyDeletion, applyOrder, requireShop } from './source-orders';
import { readerFor, recordSync, startSync } from './sync';

const { trusted } = mongoose;
const LISTED = 20;
export const WAITING = ['queued', 'running', 'retrying'];
export const STOPPED = ['failed', 'dead'];

async function requireIntegration(scope: WorkspaceScope, id: string) {
  const integration = await scope.findOne('Integration', { _id: id });
  const store = integration && (await scope.findOne('Store', { _id: integration.storeId }));
  if (!store) throw notFound('Integration not found.');
  return { integration, store };
}

async function describe(
  scope: WorkspaceScope,
  integration: IntegrationDoc,
  store: StoreDoc,
): Promise<Integrations['items'][number]> {
  const jobs = (states: string[]) =>
    scope.count('Job', { integrationId: integration._id, state: trusted({ $in: states }) });
  const [orders, waiting, stopped] = await Promise.all([
    scope.count('Order', { storeId: store._id }),
    jobs(WAITING),
    jobs(STOPPED),
  ]);
  const { version, name, state, mode, answer, everyMinutes, problem } = integration;
  const lastSyncAt = store.lastSyncAt ?? null;
  const limit = scope.now().getTime() - STALE_SYNC_HOURS * 3_600_000;
  return {
    id: String(integration._id),
    ...{ version, name, state, mode, answer, orders, waiting, stopped },
    everyMinutes: everyMinutes as Integration['everyMinutes'],
    store: { slug: store.slug, name: store.name },
    lastSyncAt: lastSyncAt?.toISOString() ?? null,
    stale: !lastSyncAt || lastSyncAt.getTime() <= limit,
    lastEventAt: integration.lastEventAt?.toISOString() ?? null,
    problem: problem
      ? { category: problem.category, message: problem.message, at: problem.at.toISOString() }
      : null,
  };
}

export async function listIntegrations(scope: WorkspaceScope): Promise<Integrations> {
  const [stores, integrations, channels] = await Promise.all([
    scope.stores(),
    scope.find('Integration', {}),
    scope.find('Channel', {}),
  ]);
  const items = integrations.map(async (integration) => {
    const store = stores.find((item) => item._id.equals(integration.storeId));
    return store ? [await describe(scope, integration, store)] : [];
  });
  const native = stores
    .filter((store) => store.type === 'native')
    .map(async (store) => {
      const through = (type: string) => {
        const channel = channels.find((c) => c.type === type && c.storeId.equals(store._id));
        return channel ? scope.count('Order', { channelId: channel._id }) : 0;
      };
      return {
        store: { slug: store.slug, name: store.name },
        shopOpen: store.shopOpen,
        shopOrders: await through('storefront'),
        importedOrders: await through('csv'),
      };
    });
  return { items: (await Promise.all(items)).flat(), native: await Promise.all(native) };
}

export async function getIntegration(scope: WorkspaceScope, id: string): Promise<Integration> {
  const { integration, store } = await requireIntegration(scope, id);
  const about = { integrationId: integration._id };
  const [row, runs, inbox] = await Promise.all([
    describe(scope, integration, store),
    scope.find('SyncRun', about, { sort: { startedAt: -1, _id: -1 }, limit: LISTED }),
    scope.find('InboxMessage', about, { sort: { receivedAt: -1, _id: -1 }, limit: LISTED }),
  ]);
  return {
    ...row,
    webhookPath: `/api/v1/webhooks/woocommerce/${integration.ref}`,
    runs: runs.map((run) => ({
      id: String(run._id),
      jobId: String(run.jobId),
      state: run.state,
      startedBy: run.startedBy,
      startedAt: run.startedAt.toISOString(),
      endedAt: run.endedAt?.toISOString() ?? null,
      pages: run.pages,
      seen: run.seen,
      created: run.created,
      updated: run.updated,
      unchanged: run.unchanged,
      rejected: run.rejected,
      issues: run.issues,
    })),
    inbox: inbox.map((item) => ({
      id: String(item._id),
      jobId: item.jobId ? String(item.jobId) : null,
      topic: item.topic,
      deliveryId: item.deliveryId,
      receivedAt: item.receivedAt.toISOString(),
      repeats: item.repeats,
      outcome: item.outcome,
      order: item.orderNumber ?? null,
    })),
  };
}

export async function updateIntegration(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: UpdateIntegration,
): Promise<string> {
  const { integration } = await requireIntegration(scope, id);
  return runOnce(scope, key, `integration.edit:${id}`, input, async (tx) => {
    const { version, ...fields } = input;
    const { everyMinutes, state } = fields;
    const automatic = state === 'active' && everyMinutes > 0;
    const saved = await scope.update(
      'Integration',
      { _id: integration._id, version },
      {
        $set: {
          ...fields,
          nextSyncAt: automatic ? new Date(Date.now() + everyMinutes * 60_000) : null,
        },
        $inc: { version: 1 },
      },
      tx,
    );
    if (!saved) throw stale();
    if (state === 'paused' && saved.openJobId) {
      const open = await scope.find(
        'Job',
        { _id: saved.openJobId, state: trusted({ $in: ['queued', 'retrying'] }) },
        { tx },
      );
      if (open[0]) {
        await cancelJobs(scope, tx, open, 'Cancelled, because the integration was paused.');
        const endedAt = scope.eventTime();
        await scope.update(
          'SyncRun',
          { _id: open[0].subjectId },
          { $set: { state: 'failed', endedAt } },
          tx,
        );
        await scope.update('Integration', { _id: saved._id }, { $set: { openJobId: null } }, tx);
      }
    }
    const change =
      integration.state === state ? 'changed' : state === 'paused' ? 'paused' : 'resumed';
    await audit(scope, tx, {
      action: `integration.${change}`,
      resourceType: 'integration',
      resourceId: integration._id,
      summary: `Integration ${integration.name} ${change}`,
    });
    return id;
  });
}

/** Asks the shop for one order and saves nothing. */
export async function testIntegration(
  scope: WorkspaceScope,
  id: string,
  input: { version: number },
): Promise<TestResult> {
  const { integration } = await requireIntegration(scope, id);
  if (integration.version !== input.version) throw stale();
  try {
    await readerFor(scope, integration).test();
    return { ok: true, message: 'The simulated shop answered. No real shop was contacted.' };
  } catch (error) {
    if (error instanceof JobError) return { ok: false, message: error.message };
    throw error;
  }
}

export async function syncNow(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: { version: number },
): Promise<string> {
  await requireIntegration(scope, id);
  return runOnce(scope, key, `integration.sync:${id}`, input, async (tx) => {
    const integration = await scope.findOne('Integration', { _id: id }, tx);
    if (integration?.version !== input.version) throw stale();
    const jobId = await startSync(scope, tx, integration);
    await recordSync(scope, tx, integration);
    return jobId;
  });
}

/** Processes one accepted webhook. All of it is saved together with the end of the job. */
export const webhookHandler: Handler = {
  async run({ scope, job }) {
    const message = await scope.findOne('InboxMessage', { _id: job.subjectId });
    if (!message) throw new JobError('invalid', 'The message no longer exists.');
    const payload = message.payload as Reduced;
    return async (tx) => {
      const shop = await requireShop(scope, message.integrationId, tx);
      const outcome =
        message.topic === 'order.deleted'
          ? await applyDeletion(scope, tx, shop, payload)
          : await applyOrder(scope, tx, shop, payload, false);
      await scope.update(
        'InboxMessage',
        { _id: message._id },
        { $set: { outcome, payload: withoutPerson(payload) } },
        tx,
      );
      return {
        created: 'New order saved',
        updated: 'Order updated',
        unchanged: 'Nothing new, so nothing was changed',
        stale: 'Older than what is stored, so nothing was changed',
      }[outcome];
    };
  },
  async failed({ scope, job }, tx, { stopped }) {
    if (!stopped) return;
    await scope.update('InboxMessage', { _id: job.subjectId }, { $set: { outcome: 'failed' } }, tx);
  },
};
