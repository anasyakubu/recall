import { existsSync } from 'node:fs';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { TestProject } from 'vitest/node';

/** One MongoDB for the whole run. Each test file uses its own database in it. */
export default async function setup(project: TestProject) {
  if (process.env.TEST_MONGODB_URI) { project.provide('mongo', process.env.TEST_MONGODB_URI); return; }
  const systemBinary = [process.env.MONGOMS_SYSTEM_BINARY, '/opt/mm/root/envs/mongo/bin/mongod'].find((p) => p && existsSync(p));
  const server = await MongoMemoryServer.create(systemBinary ? { binary: { systemBinary, checkMD5: false } } : {});
  project.provide('mongo', server.getUri());
  return async () => { await server.stop(); };
}
declare module 'vitest' { interface ProvidedContext { mongo: string } }
