import type { TestProject } from 'vitest/node';
import { startReplicaSet } from '../../../scripts/mongo';

declare module 'vitest' {
  interface ProvidedContext {
    mongoUri: string;
  }
}

export default async function setup(project: TestProject) {
  const server = await startReplicaSet();
  project.provide('mongoUri', server.getUri());
  return async () => {
    await server.stop();
  };
}
