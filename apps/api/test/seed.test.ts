import { expect, it } from 'vitest';
import { AuditLog, Order, SessionModel, StoreModel, User, WorkspaceModel } from '../src/db/models';
import { buildSeed } from '../src/seed/data';
import { fillWhenEmpty, loadFirstSeed } from '../src/seed/load';
import { useSeededDatabase } from './harness';

useSeededDatabase();

it('fills a hosted database only while nobody has used it, and never deletes', async () => {
  const data = buildSeed('not a real hash');
  const orders = await Order.countDocuments();
  const audits = await AuditLog.countDocuments();
  await expect(loadFirstSeed(data)).rejects.toThrow('already holds data');

  // One account is enough to count as used.
  await WorkspaceModel.deleteMany({});
  await Order.deleteMany({});
  await expect(loadFirstSeed(data)).rejects.toThrow('already holds data');
  expect(await StoreModel.countDocuments()).toBeGreaterThan(0);
  expect(await AuditLog.countDocuments()).toBe(audits);

  const { db } = User;
  await db.dropDatabase();
  const counts = await loadFirstSeed(data);
  expect(counts.orders).toBe(orders);
  expect(await Order.countDocuments()).toBe(orders);
  expect(await SessionModel.countDocuments()).toBe(0);
  const unique = (await Order.listIndexes()).filter((index) => index.unique);
  expect(unique.length).toBeGreaterThan(0);
});

it('fills an empty database at the start once, and reports an interrupted fill', async () => {
  const build = () => Promise.resolve(buildSeed('not a real hash'));
  await User.db.dropDatabase();
  expect(await fillWhenEmpty(build)).toBe(true);
  const orders = await Order.countDocuments();
  expect(await fillWhenEmpty(build)).toBe(false);
  expect(await Order.countDocuments()).toBe(orders);

  await User.db.dropDatabase();
  await User.insertMany(buildSeed('not a real hash').users);
  await expect(fillWhenEmpty(build)).rejects.toThrow('interrupted');
  expect(await Order.countDocuments()).toBe(0);
});
