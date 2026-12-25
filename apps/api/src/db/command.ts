import { createHash } from 'node:crypto';
import mongoose, { type ClientSession } from 'mongoose';
import { HttpError } from '../http/errors';
import type { WorkspaceScope } from './scope';

const KEY_DAYS = 7;
/** Changes one private demo copy accepts, so nobody can fill the database. */
export const DEMO_WRITE_LIMIT = 300;

/** Runs all steps or none. Conflicting transactions are retried by the driver. */
export async function transact<T>(run: (tx: ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(() => run(session), {
      readConcern: { level: 'snapshot' },
      writeConcern: { w: 'majority' },
    });
  } finally {
    await session.endSession();
  }
}

/** The unique index fields a failed write ran into. Empty for every other error. */
function duplicateOf(error: unknown): object {
  const failure = error as { code?: number; keyPattern?: object } | null;
  return failure?.code === 11000 ? (failure.keyPattern ?? {}) : {};
}

/** Turns a unique index violation on `field` into a message for the person. */
export async function uniqueField<T>(
  field: string,
  path: string,
  message: string,
  run: () => Promise<T>,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (field in duplicateOf(error)) {
      throw new HttpError(409, 'ALREADY_EXISTS', message, [{ path, message }]);
    }
    throw error;
  }
}

/**
 * Runs a command at most once per key. The key is stored in the same
 * transaction as the work, so either both exist or neither does. A repeat
 * returns the first result. The same key with different input is refused.
 */
export async function runOnce(
  scope: WorkspaceScope,
  key: string,
  command: string,
  input: unknown,
  run: (tx: ClientSession) => Promise<{ toString(): string }>,
): Promise<string> {
  const requestHash = createHash('sha256')
    .update(JSON.stringify([scope.actor.id, command, input]))
    .digest('hex');
  const earlier = async (tx?: ClientSession) => {
    const row = await scope.findOne('Command', { key }, tx);
    if (row && (row.requestHash !== requestHash || !row.result)) {
      throw new HttpError(
        409,
        'KEY_REUSED',
        'This request was already used for something else. Reload the page and try again.',
      );
    }
    return row?.result ?? null;
  };
  try {
    return await transact(async (tx) => {
      const done = await earlier(tx);
      if (done) return done;
      if (scope.workspace.demoCopy && (await scope.count('Command', {})) >= DEMO_WRITE_LIMIT) {
        throw new HttpError(
          429,
          'DEMO_LIMIT',
          'This demo copy has reached its limit of changes. Leave the demo and open a new one.',
        );
      }
      const expiresAt = new Date(Date.now() + KEY_DAYS * 86_400_000);
      // Written first, so a simultaneous repeat waits here before touching anything else.
      const [id] = await scope.insert('Command', [{ key, requestHash, expiresAt }], tx);
      const result = String(await run(tx));
      await scope.update('Command', { _id: id }, { $set: { result } }, tx);
      return result;
    });
  } catch (error) {
    // The twin finished between our read and our write.
    if ('key' in duplicateOf(error)) {
      const done = await earlier();
      if (done) return done;
    }
    throw error;
  }
}

export const stale = () =>
  new HttpError(
    409,
    'CHANGED_ELSEWHERE',
    'Someone else changed this since you opened it. The latest version is shown now.',
  );

/** Records who did what. Part of the same transaction as the change. */
export async function audit(
  scope: WorkspaceScope,
  tx: ClientSession,
  entry: {
    action: string;
    resourceType: 'order' | 'product' | 'inventory' | 'location' | 'customer' | 'report' | 'source';
    resourceId: unknown;
    summary: string;
  },
): Promise<void> {
  const { id, name, requestId } = scope.actor;
  await scope.insert(
    'AuditLog',
    [{ ...entry, actorId: id, actorName: name, requestId, at: scope.now() }],
    tx,
  );
}
