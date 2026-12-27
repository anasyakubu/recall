/** Starts MongoDB for local work and keeps its data in .local/mongo. Does nothing if something is already listening. */
import { existsSync, mkdirSync } from 'node:fs';
import { connect } from 'node:net';
import { resolve } from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';

const port = Number(process.env.DEV_DB_PORT ?? 27027);
const busy = await new Promise((ok) => { const c = connect(port, '127.0.0.1', () => { c.destroy(); ok(true); }); c.on('error', () => ok(false)); });
if (busy) { console.log(`MongoDB is already running on port ${port}`); setInterval(() => {}, 1 << 30); }
else {
  const dbPath = resolve('.local/mongo'); mkdirSync(dbPath, { recursive: true });
  const systemBinary = [process.env.MONGOMS_SYSTEM_BINARY, '/opt/mm/root/envs/mongo/bin/mongod'].find((p) => p && existsSync(p));
  const server = await MongoMemoryServer.create({ instance: { port, dbPath, storageEngine: 'wiredTiger' }, ...(systemBinary ? { binary: { systemBinary, checkMD5: false } } : {}) });
  console.log(`MongoDB ready at ${server.getUri()}`);
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { await server.stop({ doCleanup: false }); process.exit(0); });
}
