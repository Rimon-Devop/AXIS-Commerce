import mongoose from 'mongoose';
import { z } from 'zod';
import type { StoreDoc } from '../db/models';
import type { WorkspaceScope } from '../db/scope';
import { HttpError, notFound } from '../http/errors';

export async function requireStore(scope: WorkspaceScope, slug: string): Promise<StoreDoc> {
  const store = await scope.findOne('Store', { slug });
  if (!store) throw notFound('Store not found.');
  return store;
}

/** Imported records belong to the store they came from. AXIS never changes them. */
export function requireNative(store: StoreDoc): void {
  if (store.type === 'imported') {
    throw new HttpError(
      409,
      'SOURCE_OWNED',
      `${store.name} is imported. Change this in the store it comes from.`,
    );
  }
}

export const oid = (value: string) => new mongoose.Types.ObjectId(value);

/** Matches text anywhere, ignoring case. The input is escaped, so it is never a pattern. */
export const contains = (text: string) => ({
  $regex: text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
  $options: 'i',
});

const cursorSchema = z.tuple([z.iso.datetime(), z.string().regex(/^[0-9a-f]{24}$/)]);

export const encodeCursor = (at: Date, id: unknown) =>
  Buffer.from(JSON.stringify([at, id])).toString('base64url');

/** Matches rows after the cursor in newest-first order. */
export function afterCursor(value: string | undefined, field: string) {
  if (!value) return [];
  try {
    const [at, id] = cursorSchema.parse(JSON.parse(Buffer.from(value, 'base64url').toString()));
    const time = new Date(at);
    return [
      { $match: { $or: [{ [field]: { $lt: time } }, { [field]: time, _id: { $lt: oid(id) } }] } },
    ];
  } catch {
    throw new HttpError(400, 'INVALID_CURSOR', 'This page link is no longer valid.');
  }
}

/** Demo data must stay invented, so only addresses that can never exist are taken. */
export const isInvented = (email: string) =>
  /(?:\.|@)(?:test|example|invalid)$|@example\.(?:com|net|org)$/.test(email);
