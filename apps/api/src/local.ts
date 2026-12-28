import { connectDb, createServices, dispatchReminders, ensureIndexes, loadEnv, LocalQueue, sweepStuck } from '@recall/core';
import { createApp } from './create-app.js';

/** Local entry only. It adds what AWS does in production: running queued jobs and the reminder schedule. */
const env = loadEnv();
const s = createServices(env);
if (env.production) throw new Error('local.ts is for local use. In production the API runs from index.ts.');
await connectDb(env.MONGODB_URI, env.MONGODB_DB);
await ensureIndexes();
if (s.queue instanceof LocalQueue) {
  const { handleMessage } = await import('@recall/core/jobs');
  s.queue.handler = (m) => handleMessage(s, m);
  setInterval(() => { void dispatchReminders(s).then(() => sweepStuck()).catch((err: unknown) => s.log.error({ err }, 'schedule failed')); }, 60_000).unref();
}
const port = Number(process.env.PORT ?? 4000);
createApp(s).listen(port, () => { s.log.info({ port, database: env.MONGODB_DB, ai: env.AI_PROVIDER, storage: env.STORAGE_DRIVER }, 'API ready'); });
