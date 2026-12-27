/** Lays out a function made by `vercel build` as Vercel would, then sends it requests. Usage: node scripts/check-vercel-api.mjs <repo copy with .vercel/output> */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, existsSync, lstatSync, readlinkSync, symlinkSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';
const root = resolve(process.argv[2]), func = join(root, '.vercel/output/functions/index.func'), out = mkdtempSync(join(tmpdir(), 'func-'));
const config = JSON.parse(readFileSync(join(func, '.vc-config.json'), 'utf8'));
cpSync(func, out, { recursive: true, verbatimSymlinks: true });
for (const [to, from] of Object.entries(config.filePathMap ?? {})) {
  const a = join(root, from), b = join(out, to); if (existsSync(b)) continue;
  mkdirSync(dirname(b), { recursive: true });
  if (lstatSync(a).isSymbolicLink()) symlinkSync(readlinkSync(a), b); else cpSync(a, b, { recursive: true, verbatimSymlinks: true });
}
const systemBinary = [process.env.MONGOMS_SYSTEM_BINARY, '/opt/mm/root/envs/mongo/bin/mongod'].find((p) => p && existsSync(p));
const mongo = await MongoMemoryServer.create(systemBinary ? { binary: { systemBinary, checkMD5: false } } : {});
Object.assign(process.env, { VERCEL: '1', NODE_ENV: 'production', LOG_LEVEL: 'silent', MONGODB_URI: `${mongo.getUri()}v`, WEB_ORIGIN: 'https://recall.example', ACCESS_TOKEN_SECRET: 'x'.repeat(32), LINK_SECRET: 'x'.repeat(32), S3_BUCKET: 'b', MAIL_FROM: 'a@b.co', JOBS_QUEUE_URL: 'https://sqs.example', PUSH_DRIVER: 'off', AI_PROVIDER: 'openai', OPENAI_API_KEY: 'x', OPENAI_MAIN_MODEL: 'm', OPENAI_FAST_MODEL: 'f' });
console.log('entry', config.handler, 'maxDuration', config.maxDuration, 'files', Object.keys(config.filePathMap ?? {}).length);
const { default: app } = await import(join(out, config.handler));
const server = createServer(app).listen(0); const base = `http://127.0.0.1:${server.address().port}`;
let bad = 0; const check = async (name, path, want, init) => { const r = await fetch(base + path, init); const t = await r.text(); if (r.status !== want) bad++; console.log(r.status === want ? 'ok  ' : 'FAIL', name, r.status, t.slice(0, 120)); };
await check('health', '/api/health', 200); await check('unknown', '/api/x', 401); await check('needs sign-in', '/api/sync/pull', 401);
await check('wrong password', '/api/auth/signin', 401, { method: 'POST', headers: { origin: 'https://recall.example', 'x-recall-request': '1', 'content-type': 'application/json' }, body: JSON.stringify({ email: 'a@b.co', password: 'x' }) });
server.close(); await mongo.stop(); process.exit(bad ? 1 : 0);
