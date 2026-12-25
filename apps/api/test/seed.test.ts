import { expect, it } from 'vitest';
import { AuditLog, Order, SessionModel, StoreModel, User, WorkspaceModel } from '../src/db/models';
import { buildSeed } from '../src/seed/data';
import { loadFirstSeed } from '../src/seed/load';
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
