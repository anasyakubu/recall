import { applyOps, AppError, dismissJob, estimateGeneration, exportAccount, getJob, listActiveJobs, MediaModel, mediaKey, notFound, pullChanges, PushSubscriptionModel, readUsage, retryJob, sha256, startGeneration, type Services } from '@recall/core';
import { createMediaSchema, generateSchema, MAX_IMAGE_BYTES, pushSchema, pushSubscriptionSchema } from '@recall/shared';
import { Router } from 'express';
import { z } from 'zod';
import { idParam, limitUser, MINUTE, parse } from '../http.js';

function imageMime(b: Uint8Array): string | null {
  const a = Buffer.from(b.subarray(0, 12)).toString('latin1');
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (a.startsWith('\x89PNG')) return 'image/png';
  if (a.startsWith('GIF8')) return 'image/gif';
  if (a.startsWith('RIFF') && a.slice(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export function studyRoutes(s: Services): Router {
  const r = Router();

  /* Sync */
  r.post('/sync/push', limitUser('push', 600, 10 * MINUTE), async (req, res) => { res.json(await applyOps(req.userId, parse(pushSchema, req.body).ops)); });
  r.get('/sync/pull', async (req, res) => { res.json(await pullChanges(req.userId, parse(z.object({ cursor: z.coerce.number().int().min(0).default(0) }), req.query).cursor)); });

  /* Generation */
  r.get('/usage', async (req, res) => { res.json(await readUsage(s.env, req.userId)); });
  r.post('/generate/estimate', async (req, res) => { res.json(await estimateGeneration(s.env, req.userId, parse(generateSchema, req.body))); });
  r.post('/generate', limitUser('generate', 40), async (req, res) => { res.status(202).json({ job: await startGeneration(s, req.userId, parse(generateSchema, req.body)) }); });
  r.get('/jobs', async (req, res) => { res.json({ jobs: await listActiveJobs(req.userId) }); });
  r.get('/jobs/:id', async (req, res) => { res.json({ job: await getJob(req.userId, idParam(req)) }); });
  r.post('/jobs/:id/retry', limitUser('generate', 40), async (req, res) => { res.status(202).json({ job: await retryJob(s, req.userId, idParam(req)) }); });
  r.delete('/jobs/:id', async (req, res) => { await dismissJob(req.userId, idParam(req)); res.status(204).end(); });

  /* Card images */
  r.post('/media', limitUser('media', 300), async (req, res) => {
    const b = parse(createMediaSchema, req.body);
    if (b.size > MAX_IMAGE_BYTES) throw new AppError(413, 'too_large', 'Images can be up to 8 MB.');
    const key = mediaKey(req.userId, b.id), now = Date.now();
    const old = await MediaModel.findById(b.id).lean();
    if (old && old.userId !== req.userId) throw notFound('image');
    if (old?.status === 'ready') { res.json({ ready: true }); return; }
    await MediaModel.updateOne({ _id: b.id, userId: req.userId }, { $set: { key, mime: b.mime, size: b.size, status: 'uploading' }, $setOnInsert: { createdAt: now } }, { upsert: true });
    res.status(201).json({ ready: false, upload: await s.storage.presignUpload({ key, mime: b.mime, maxBytes: MAX_IMAGE_BYTES }) });
  });
  r.post('/media/:id/complete', async (req, res) => {
    const m = await MediaModel.findOne({ _id: idParam(req), userId: req.userId }).lean();
    if (!m) throw notFound('image');
    if (m.status !== 'ready') {
      const size = await s.storage.size(m.key);
      if (size === null) throw new AppError(409, 'not_uploaded', 'The image has not arrived yet. Try again.');
      if (size > MAX_IMAGE_BYTES || imageMime(await s.storage.get(m.key)) !== m.mime) {
        await s.storage.delete([m.key]); await MediaModel.deleteOne({ _id: m._id, userId: req.userId });
        throw new AppError(415, 'bad_image', 'That file is not a JPG, PNG, WebP or GIF image.');
      }
      await MediaModel.updateOne({ _id: m._id, userId: req.userId }, { $set: { status: 'ready', size } });
    }
    res.json({ ok: true });
  });
  r.get('/media/:id', async (req, res) => {
    const m = await MediaModel.findOne({ _id: idParam(req), userId: req.userId, status: 'ready' }).lean();
    if (!m) throw notFound('image');
    res.json({ url: await s.storage.presignDownload(m.key, { mime: m.mime }), mime: m.mime });
  });

  /* Push */
  r.get('/push/key', (_req, res) => { res.json({ key: s.push ? s.env.VAPID_PUBLIC_KEY ?? null : null }); });
  r.post('/push/subscriptions', async (req, res) => {
    const b = parse(pushSubscriptionSchema, req.body), _id = sha256(b.endpoint);
    // A shared browser keeps one endpoint, so it moves to whoever signed in last.
    await PushSubscriptionModel.updateOne({ _id }, { $set: { userId: req.userId, endpoint: b.endpoint, keys: b.keys, createdAt: Date.now() } }, { upsert: true });
    res.status(201).json({ ok: true });
  });
  r.delete('/push/subscriptions', async (req, res) => {
    const { endpoint } = parse(z.object({ endpoint: z.string().max(2000) }), req.body);
    await PushSubscriptionModel.deleteOne({ _id: sha256(endpoint), userId: req.userId });
    res.status(204).end();
  });

  r.get('/account/export', limitUser('export', 10), async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="recall-export-${new Date().toISOString().slice(0, 10)}.json"`);
    for await (const part of exportAccount(req.userId)) if (!res.write(part)) await new Promise((ok) => res.once('drain', ok));
    res.end();
  });
  return r;
}
