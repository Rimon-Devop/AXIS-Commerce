import { mkdirSync } from 'node:fs';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';

export const MONGO_VERSION = '9.0.9';

/**
 * Starts a real mongod as a one-node replica set. Set MONGOMS_SYSTEM_BINARY to
 * use an installed mongod. Otherwise the pinned version is downloaded once.
 */
export async function startReplicaSet(options: { port?: number; dbPath?: string } = {}) {
  if (options.dbPath) mkdirSync(options.dbPath, { recursive: true });
  return MongoMemoryReplSet.create({
    binary: { version: MONGO_VERSION },
    replSet: { name: 'rs0', count: 1, storageEngine: 'wiredTiger' },
    instanceOpts: [
      {
        ...(options.port ? { port: options.port } : {}),
        ...(options.dbPath ? { dbPath: options.dbPath } : {}),
        storageEngine: 'wiredTiger',
      },
    ],
  });
}
