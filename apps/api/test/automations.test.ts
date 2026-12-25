import { beforeEach, describe, expect, it } from 'vitest';
import type { Automations, Jobs, Notifications } from '@axis/contracts';
import { DailySummaryModel } from '../src/db/models';
import { plan } from '../src/worker/worker';
import type { signIn } from './harness';
import { makeApp, openDemo, useSeededDatabase, work } from './harness';

useSeededDatabase();
const { app } = makeApp({ DEMO_MAX_COPIES: '200' });
const W = '/workspaces/tarnwood';
let owner: Awaited<ReturnType<typeof signIn>>;
beforeEach(async () => {
  owner = await openDemo(app);
});
interface Balance {
  id: string;
  version: number;
  sku: string;
  onHand: number;
  reserved: number;
  reorderPoint: number;
}
const balance = async (sku: string) => {
  const list = await owner.get(`${W}/inventory?store=tarnwood-home&q=${sku}`).expect(200);
  return list.body.items[0] as Balance;
};
/** Sets the available stock of one place, through the same command people use. */
const setAvailable = async (sku: string, available: number) => {
  const { id, version, onHand, reserved } = await balance(sku);
  await owner
    .post(`${W}/inventory/adjust`)
    .send({ balanceId: id, version, change: available + reserved - onHand, reason: 'Count' })
    .expect(200);
};
const alerts = async (sku: string) =>
  ((await owner.get(`${W}/notifications`).expect(200)).body as Notifications).items.filter(
    (item) => item.target.kind === 'inventory' && item.target.id === sku,
  );
const jobs = async (type: string) =>
  ((await owner.get(`${W}/activity?type=${type}&limit=100`).expect(200)).body as Jobs).items;
const settings = async () => (await owner.get(`${W}/automations`).expect(200)).body as Automations;
const change = async (fields: object) => {
  const { version, lowStock, dailySummary } = await settings();
  await owner
    .patch(`${W}/automations`)
    .send({ version, lowStock, dailySummary, ...fields })
    .expect(200);
};

describe('the low-stock alert', () => {
  const sku = 'MUG-SAND';
  it('comes once when stock falls, and again only after it recovered', async () => {
    const { reorderPoint } = await balance(sku);
    await setAvailable(sku, reorderPoint + 5);
    await work();
    const before = (await alerts(sku)).length;
    await setAvailable(sku, reorderPoint);
    await work();
    expect(await alerts(sku)).toHaveLength(before + 1);
    expect((await alerts(sku))[0]).toMatchObject({ severity: 'warning', store: 'tarnwood-home' });
    await setAvailable(sku, reorderPoint - 1);
    await work();
    expect(await alerts(sku)).toHaveLength(before + 1);
    await setAvailable(sku, reorderPoint + 1);
    await setAvailable(sku, 0);
    await work();
    expect(await alerts(sku)).toHaveLength(before + 2);
    expect((await alerts(sku))[0]).toMatchObject({ severity: 'critical' });
  });

  it('is not shown when stock has recovered before the worker gets to it', async () => {
    const { reorderPoint } = await balance(sku);
    await setAvailable(sku, reorderPoint + 5);
    await work();
    const before = (await alerts(sku)).length;
    await setAvailable(sku, reorderPoint);
    await setAvailable(sku, reorderPoint + 5);
    await work();
    expect(await alerts(sku)).toHaveLength(before);
    expect((await jobs('lowStock'))[0]?.result).toMatch(/already recovered/);
  });

  it('can be switched off', async () => {
    const { reorderPoint } = await balance(sku);
    await setAvailable(sku, reorderPoint + 5);
    await work();
    await change({ lowStock: false });
    const before = (await jobs('lowStock')).length;
    await setAvailable(sku, 0);
    await work();
    expect(await jobs('lowStock')).toHaveLength(before);
  });
});

describe('the daily summary', () => {
  it('is written once for the last finished day, with the figures of the dashboard', async () => {
    expect((await settings()).summaries).toEqual([]);
    await Promise.all([plan(), plan()].map((run) => run.catch(() => undefined)));
    await plan();
    await work();
    await plan();
    await work();
    const { summaries } = await settings();
    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({ day: '2026-11-29', stoppedJobs: 1 });
    for (const [name, slug] of [
      ['Tarnwood Home', 'tarnwood-home'],
      ['Tarnwood Dhaka', 'tarnwood-dhaka'],
    ]) {
      const period = `store=${slug}&from=2026-11-29&to=2026-11-29`;
      const { body } = await owner.get(`${W}/dashboard/summary?${period}`).expect(200);
      expect(summaries[0]?.stores.find((store) => store.name === name)).toMatchObject({
        currency: body.currency,
        orderCount: body.current.orderCount,
        netSalesMinor: body.current.netSalesMinor,
        open: body.openFulfillment.count,
      });
    }
    const list = (await owner.get(`${W}/notifications`).expect(200)).body as Notifications;
    expect(list.items.filter((item) => item.target.kind === 'summary')).toHaveLength(1);
  });

  it('is not written when switched off', async () => {
    await change({ dailySummary: false });
    const before = await DailySummaryModel.countDocuments();
    await plan();
    await work();
    expect((await settings()).summaries).toEqual([]);
    expect(await DailySummaryModel.countDocuments()).toBeGreaterThanOrEqual(before);
  });

  it('refuses a change to settings somebody else has changed', async () => {
    const { version } = await settings();
    await change({ dailySummary: false });
    await owner
      .patch(`${W}/automations`)
      .send({ version, lowStock: true, dailySummary: true })
      .expect(409);
  });
});
