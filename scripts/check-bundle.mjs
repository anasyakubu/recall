/** Runs the built Lambda file against a real database and real files, to prove the bundle is complete. Needs `pnpm build` first. */
import { mkdtemp, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { MongoMemoryServer } from 'mongodb-memory-server';

const core = await import(createRequire(resolve('apps/api/package.json')).resolve('@recall/core').replace(/^/, 'file://')).catch(() => import(resolve('packages/core/dist/index.js')));
const systemBinary = [process.env.MONGOMS_SYSTEM_BINARY, '/opt/mm/root/envs/mongo/bin/mongod'].find((p) => p && existsSync(p));
const mongo = await MongoMemoryServer.create(systemBinary ? { binary: { systemBinary, checkMD5: false } } : {});
Object.assign(process.env, { NODE_ENV: 'test', LOG_LEVEL: process.env.CHECK_LOG ?? 'silent', MONGODB_URI: `${mongo.getUri()}bundle`, WEB_ORIGIN: 'http://localhost', ACCESS_TOKEN_SECRET: 'x'.repeat(32), LINK_SECRET: 'x'.repeat(32), STORAGE_DRIVER: 'local', MAIL_DRIVER: 'local', QUEUE_DRIVER: 'local', OCR_DRIVER: 'local', PUSH_DRIVER: 'off', AI_PROVIDER: 'mock', LOCAL_DIR: await mkdtemp(join(tmpdir(), 'recall-bundle-')), LOCAL_OCR_DIR: resolve('samples/ocr') });
const s = core.createServices(core.loadEnv()); await core.connectDb(s.env.MONGODB_URI, s.env.MONGODB_DB);
s.queue.handler = async () => {};
delete globalThis.__recallDb; // the bundle carries its own database driver, so it needs its own connection
const { handler } = await import(resolve('apps/workers/dist/jobs.mjs'));
const ctx = { getRemainingTimeInMillis: () => 800_000 };
const user = randomUUID(); let bad = 0;
for (const f of ['cell-biology.pdf', 'rivers-scanned.pdf', 'networks.pptx', 'french-revolution.docx', 'economics-notes.jpg', 'economics-notes.heic']) {
  const id = randomUUID(), key = `${core.materialPrefix(user, id)}original`;
  await s.storage.put(key, new Uint8Array(await readFile(join('samples', f))), '');
  await core.serverInsert('material', user, [{ _id: id, title: f, fileName: f, courseId: null, kind: null, size: 1, status: 'queued', unitName: 'page', createdAt: 1, deletedAt: null, key }]);
  const job = await core.startExtraction(s, user, id);
  const out = await handler({ Records: [{ messageId: '1', body: JSON.stringify({ type: 'job', jobId: job._id }), attributes: {} }] }, ctx);
  const m = await core.MaterialModel.findById(id).lean();
  const ok = m.status === 'ready' && !out.batchItemFailures.length; if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', f, m.status, m.passageCount, m.error?.message ?? '');
}
await core.closeDb(); await mongo.stop(); process.exit(bad ? 1 : 0);
