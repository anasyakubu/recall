/** Starts a clean copy of Recall for the browser tests: its own database, folder and ports, and the production web build. */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';

const root = resolve(import.meta.dirname, '..'), dir = resolve(root, '.local/e2e'), web = 5273, api = 4100, origin = `http://localhost:${web}`;
if (!existsSync(resolve(root, 'apps/web/dist/index.html'))) throw new Error('Run "pnpm build" first. These tests use the production build.');
rmSync(dir, { recursive: true, force: true });
const systemBinary = [process.env.MONGOMS_SYSTEM_BINARY, '/opt/mm/root/envs/mongo/bin/mongod'].find((p) => p && existsSync(p));
const mongo = await MongoMemoryServer.create(systemBinary ? { binary: { systemBinary, checkMD5: false } } : {});
const secret = () => randomBytes(32).toString('hex');
const run = (cwd, cmd, args, env) => spawn(cmd, args, { cwd: resolve(root, cwd), stdio: ['ignore', 'inherit', 'inherit'], env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env } });
const children = [
  run('apps/api', resolve(root, 'node_modules/.bin/tsx'), ['src/local.ts'], {
    NODE_ENV: 'test', LOG_LEVEL: 'warn', PORT: String(api), MONGODB_URI: mongo.getUri('recall'), WEB_ORIGIN: origin, ACCESS_TOKEN_SECRET: secret(), LINK_SECRET: secret(),
    STORAGE_DRIVER: 'local', MAIL_DRIVER: 'local', QUEUE_DRIVER: 'local', OCR_DRIVER: 'local', PUSH_DRIVER: 'local', AI_PROVIDER: 'mock', LOCAL_DIR: dir, LOCAL_OCR_DIR: resolve(root, 'samples/ocr'),
  }),
  run('apps/web', 'node_modules/.bin/vite', ['preview', '--port', String(web)], { API_URL: `http://localhost:${api}` }),
];
const stop = async () => { for (const c of children) c.kill(); await mongo.stop(); process.exit(0); };
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { void stop(); });
for (const c of children) c.on('error', (e) => { console.error(e); void stop(); });
for (const c of children) c.on('exit', (code) => { if (code) { console.error('A server stopped early.'); void stop(); } });
