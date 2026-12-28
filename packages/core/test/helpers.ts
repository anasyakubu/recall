import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DEFAULT_SETTINGS } from '@recall/shared';
import { inject } from 'vitest';
import { closeDb, connectDb, createLogger, createServices, ensureIndexes, loadEnv, serverInsert, UserModel, uuid, type LocalQueue, type Services } from '../src/index.js';
import { handleMessage } from '../src/jobs.js';

export const samples = resolve(import.meta.dirname, '../../../samples');
export const sample = async (name: string) => new Uint8Array(await readFile(join(samples, name)));

export const baseEnv = {
  NODE_ENV: 'test', LOG_LEVEL: 'silent', WEB_ORIGIN: 'http://localhost:5173', ACCESS_TOKEN_SECRET: 'a'.repeat(40), LINK_SECRET: 'b'.repeat(40),
  STORAGE_DRIVER: 'local', MAIL_DRIVER: 'local', QUEUE_DRIVER: 'local', OCR_DRIVER: 'local', PUSH_DRIVER: 'local', AI_PROVIDER: 'mock', LOCAL_OCR_DIR: join(samples, 'ocr'),
};
export async function testServices(extra: Record<string, string> = {}, overrides: Partial<Services> = {}): Promise<Services & { queue: LocalQueue }> {
  const env = loadEnv({ ...baseEnv, MONGODB_URI: `${inject('mongo')}recall-${uuid().slice(0, 8)}`, LOCAL_DIR: await mkdtemp(join(tmpdir(), 'recall-')), ...extra });
  await closeDb();
  await connectDb(env.MONGODB_URI, env.MONGODB_DB);
  await ensureIndexes();
  const s = createServices(env, { log: createLogger('silent'), ...overrides }) as Services & { queue: LocalQueue };
  if ('drain' in s.queue) s.queue.handler = (m) => handleMessage(s, m);
  return s;
}
export async function makeUser(settings: Partial<typeof DEFAULT_SETTINGS> = {}, email = `${uuid()}@example.com`) {
  const id = uuid();
  await UserModel.create({ _id: id, email, passwordHash: 'x', verifiedAt: 1, createdAt: 1 });
  await serverInsert('settings', id, [{ _id: id, ...DEFAULT_SETTINGS, ...settings, reminderAt: null }]);
  return id;
}
