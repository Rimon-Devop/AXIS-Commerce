import { beforeEach, describe, expect, it } from 'vitest';
import type { Model } from 'mongoose';
import { DEMO_WRITE_LIMIT } from '../src/db/command';
import { Command, Membership, SessionModel, User, WorkspaceModel } from '../src/db/models';
import { TENANT_MODELS } from '../src/db/scope';
import { keepSpare, removeExpiredCopies } from '../src/services/demo';
import { makeApp, openDemo, signIn, useSeededDatabase } from './harness';

useSeededDatabase();
const { app } = makeApp();
const W = '/workspaces/tarnwood';
const HOME = 'store=tarnwood-home';
const NEW_PLACE = { code: 'ATTIC', name: 'Attic' };

const endAll = async () => {
  await WorkspaceModel.updateMany({ demoCopy: true }, { expiresAt: new Date(0) });
  await removeExpiredCopies();
};
beforeEach(endAll);
/** How many rows every collection holds. */
const census = async () =>
  Object.fromEntries(
    await Promise.all(
      [
        ...Object.entries(TENANT_MODELS),
        ...Object.entries({ User, Membership, WorkspaceModel }),
      ].map(
        async ([name, model]) =>
          [name, await (model as unknown as Model<unknown>).countDocuments({})] as const,
      ),
    ),
  );

describe('a private demo copy', () => {
  it('shows the same figures as the showcase, under the same address', async () => {
    const [visitor, owner] = [await openDemo(app), await signIn(app, 'owner@example.test')];
    for (const path of [
      `/dashboard/summary?${HOME}&from=2026-11-01&to=2026-11-30`,
      `/dashboard/low-stock?${HOME}`,
      `/orders/queues?${HOME}`,
    ]) {
      const [copy, original] = await Promise.all([
        visitor.get(W + path).expect(200),
        owner.get(W + path).expect(200),
      ]);
      const plain = (body: object) => JSON.stringify(body).replace(/"id":"[^"]+"/g, '"id"');
      expect(plain(copy.body)).toBe(plain(original.body));
    }
    const books = await visitor.get(`${W}/inventory/reconciliation?${HOME}`).expect(200);
    expect(books.body.mismatches).toEqual([]);
  });

  it('keeps changes away from the showcase and from other visitors', async () => {
    const [first, second, owner] = [
      await openDemo(app),
      await openDemo(app),
      await signIn(app, 'owner@example.test'),
    ];
    await first.post(`${W}/locations`).send(NEW_PLACE).expect(200);
    const codes = async (user: typeof first) =>
      (await user.get(`${W}/locations`).expect(200)).body.items.map(
        (l: { code: string }) => l.code,
      );
    expect(await codes(first)).toContain('ATTIC');
    expect(await codes(second)).not.toContain('ATTIC');
    expect(await codes(owner)).not.toContain('ATTIC');

    // Records of the showcase and of the other visitor cannot be reached by ID either.
    const orders = (await second.get(`${W}/orders?${HOME}`)).body.items;
    await first.get(`${W}/orders/${orders[0].id}`).expect(404);
    const known = await owner.get(`${W}/orders?${HOME}`);
    expect(known.body.items[0].id).not.toBe(orders[0].id);
    await first.post(`${W}/orders/${known.body.items[0].id}/notes`).send({ body: 'x' }).expect(404);
    await first.get('/workspaces/northgate').expect(404);
  });

  it('is kept when the demo is opened again in the same browser', async () => {
    const visitor = await openDemo(app);
    await visitor.post(`${W}/locations`).send(NEW_PLACE).expect(200);
    await visitor.post('/demo/sessions').send({}).expect(200);
    const places = await visitor.get(`${W}/locations`).expect(200);
    expect(places.body.items.map((l: { code: string }) => l.code)).toContain('ATTIC');
    expect(await WorkspaceModel.countDocuments({ demoCopy: true })).toBe(1);
  });

  it('can wait ready for a visitor and is given to one only', async () => {
    const waiting = () => WorkspaceModel.countDocuments({ demoCopy: true, spare: 'v1' });
    expect(await keepSpare('v1', 5, 0)).toBe(true);
    expect(await keepSpare('v1', 5, 0)).toBe(false);
    const spare = await WorkspaceModel.findOne({ spare: 'v1' }).orFail();
    const visitors = await Promise.all([openDemo(app), openDemo(app)]);
    expect(await waiting()).toBe(0);
    expect(await WorkspaceModel.countDocuments({ demoCopy: true })).toBe(2);
    const lists = await Promise.all(visitors.map((v) => v.get(`${W}/orders?${HOME}`).expect(200)));
    expect(lists[0]?.body.items[0].id).not.toBe(lists[1]?.body.items[0].id);
    expect(lists[0]?.body.items).toHaveLength(lists[1]?.body.items.length);
    // From now on it ends like any other copy.
    const given = await WorkspaceModel.findById(spare._id).orFail();
    expect(given.expiresAt?.getTime()).toBeLessThan(Date.now() + 61 * 60_000);
  });

  it('is prepared only in a quiet moment, within the limit and by this version', async () => {
    await openDemo(app);
    expect(await keepSpare('v1', 5)).toBe(false);
    expect(await keepSpare('v1', 1, 0)).toBe(false);
    expect(await keepSpare('v1', 5, 0)).toBe(true);
    expect(await keepSpare('v2', 5, 0)).toBe(true);
    expect(await WorkspaceModel.distinct('spare', { demoCopy: true })).toEqual([null, 'v2']);
    expect(await WorkspaceModel.countDocuments({ demoCopy: true })).toBe(2);
  });

  it('is removed completely after it ends, and nothing else is', async () => {
    const before = await census();
    const visitor = await openDemo(app);
    await visitor.post(`${W}/locations`).send(NEW_PLACE).expect(200);
    expect((await census()).Order).toBeGreaterThan(before.Order ?? 0);
    await visitor.post('/auth/logout').expect(204);
    await visitor.get(W).expect(401);
    expect(await removeExpiredCopies()).toBe(1);
    expect(await census()).toEqual(before);
    expect(await SessionModel.countDocuments({ demo: true })).toBe(0);
  });

  it('falls back to the read-only showcase when all copies are in use', async () => {
    const small = makeApp({ DEMO_MAX_COPIES: '1' }).app;
    expect((await openDemo(small)).session.demo).toBe('private');
    const late = await openDemo(small);
    expect(late.session).toMatchObject({ demo: 'shared', workspaces: [{ role: 'viewer' }] });
    await late.post(`${W}/locations`).send(NEW_PLACE).expect(403);
    await endAll();
    expect((await openDemo(small)).session.demo).toBe('private');
  });

  it('accepts a limited number of changes', async () => {
    const visitor = await openDemo(app);
    const { _id: workspaceId } = await WorkspaceModel.findOne({ demoCopy: true }).orFail();
    const expiresAt = new Date(Date.now() + 60_000);
    await Command.insertMany(
      Array.from({ length: DEMO_WRITE_LIMIT }, (_, i) => ({
        workspaceId,
        key: `filler-${i}`,
        requestHash: 'x',
        expiresAt,
      })),
    );
    const refused = await visitor.post(`${W}/locations`).send(NEW_PLACE).expect(429);
    expect(refused.body.error.code).toBe('DEMO_LIMIT');
  });

  it('limits how many copies one address can open', async () => {
    const limited = makeApp({}, { demoLimit: 1 }).app;
    expect((await openDemo(limited)).session.demo).toBe('private');
    await expect(openDemo(limited)).resolves.toMatchObject({
      session: { error: { code: 'RATE_LIMITED' } },
    });
  });
});
