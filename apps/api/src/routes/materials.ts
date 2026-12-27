import { AppError, deleteMaterial, findMaterial, materialPrefix, notFound, PassageModel, providerNames, serverInsert, serverPatch, startExtraction, askMaterials, uuid, viewMaterial, type Services } from '@recall/core';
import { askSchema, createMaterialSchema, deleteMaterialSchema, editPassageSchema, pasteMaterialSchema, type MaterialKind, type UploadLimits } from '@recall/shared';
import { Router } from 'express';
import { z } from 'zod';
import { idParam, limitUser, parse } from '../http.js';

/** The name only picks a content type for the upload form. The worker decides what the file really is. */
const TYPES: Record<string, { mime: string; kind: MaterialKind }> = {
  pdf: { mime: 'application/pdf', kind: 'pdf' },
  pptx: { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', kind: 'pptx' },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', kind: 'docx' },
  txt: { mime: 'text/plain', kind: 'text' }, md: { mime: 'text/plain', kind: 'text' }, markdown: { mime: 'text/plain', kind: 'text' },
  jpg: { mime: 'image/jpeg', kind: 'image' }, jpeg: { mime: 'image/jpeg', kind: 'image' }, png: { mime: 'image/png', kind: 'image' }, heic: { mime: 'image/heic', kind: 'image' }, heif: { mime: 'image/heic', kind: 'image' },
};

export function materialRoutes(s: Services): Router {
  const r = Router();
  const maxBytes = s.env.MAX_FILE_MB * 1024 * 1024;
  const blank = (id: string, o: { title: string; fileName: string; courseId: string | null; size: number; kind: MaterialKind; status: string; mime: string; key: string }) =>
    ({ _id: id, ...o, unitName: 'page', createdAt: Date.now(), deletedAt: null, progress: null, error: null, passageCount: 0, charCount: 0, ocrPassages: 0, ocrReviewed: false, emptyPassages: 0, topics: [], sha256: null });

  r.get('/limits', (_req, res) => { res.json({ maxFileMb: s.env.MAX_FILE_MB, maxPages: s.env.MAX_PAGES, aiProviders: providerNames(s.env) } satisfies UploadLimits); });

  r.post('/', limitUser('upload', 120), async (req, res) => {
    const b = parse(createMaterialSchema, req.body);
    const ext = b.fileName.split('.').pop()?.toLowerCase() ?? '';
    if (ext === 'ppt' || ext === 'doc') throw new AppError(415, 'old_format', `Recall cannot read old .${ext} files. Open it, save it as .${ext}x or PDF, and upload that version.`);
    const type = TYPES[ext];
    if (!type) throw new AppError(415, 'unsupported_type', 'Recall can read PDF, .pptx, .docx, text, Markdown and photos (JPG, PNG, HEIC).');
    if (b.size > maxBytes) throw new AppError(413, 'too_large', `This file is larger than ${s.env.MAX_FILE_MB} MB. Compress it or split it into parts.`);
    const id = uuid(), key = `${materialPrefix(req.userId, id)}original`;
    const upload = await s.storage.presignUpload({ key, mime: type.mime, maxBytes });
    await serverInsert('material', req.userId, [blank(id, { title: b.fileName.replace(/\.[^.]+$/, '').slice(0, 200) || b.fileName, fileName: b.fileName, courseId: b.courseId, size: b.size, kind: type.kind, status: 'uploading', mime: type.mime, key })]);
    res.status(201).json({ material: viewMaterial(await findMaterial(req.userId, id)), upload });
  });
  r.post('/paste', limitUser('upload', 120), async (req, res) => {
    const b = parse(pasteMaterialSchema, req.body);
    const id = uuid(), key = `${materialPrefix(req.userId, id)}original`, bytes = new TextEncoder().encode(b.text);
    await s.storage.put(key, bytes, 'text/plain');
    await serverInsert('material', req.userId, [blank(id, { title: b.title, fileName: '', courseId: b.courseId, size: bytes.length, kind: 'text', status: 'queued', mime: 'text/plain', key })]);
    await startExtraction(s, req.userId, id);
    res.status(202).json({ material: viewMaterial(await findMaterial(req.userId, id)) });
  });

  r.get('/:id', async (req, res) => { res.json({ material: viewMaterial(await findMaterial(req.userId, idParam(req))) }); });
  r.post('/:id/complete', async (req, res) => {
    const m = await findMaterial(req.userId, idParam(req));
    if (m.status === 'uploading') {
      const size = m.key ? await s.storage.size(m.key) : null;
      if (size === null) throw new AppError(409, 'not_uploaded', 'The file has not arrived yet. Upload it again.');
      if (size > maxBytes) { await s.storage.delete([m.key!]); throw new AppError(413, 'too_large', `This file is larger than ${s.env.MAX_FILE_MB} MB.`); }
      await serverPatch('material', req.userId, m._id, { size });
      await startExtraction(s, req.userId, m._id);
    }
    res.status(202).json({ material: viewMaterial(await findMaterial(req.userId, m._id)) });
  });
  r.post('/:id/retry', limitUser('retry', 60), async (req, res) => {
    const { confirmPages } = parse(z.object({ confirmPages: z.boolean().default(false) }), req.body ?? {});
    const m = await findMaterial(req.userId, idParam(req));
    if (m.status === 'failed') {
      if (!m.key || (await s.storage.size(m.key)) === null) throw new AppError(409, 'missing_file', 'The file is no longer here. Upload it again.');
      await startExtraction(s, req.userId, m._id, { confirmPages });
    }
    res.status(202).json({ material: viewMaterial(await findMaterial(req.userId, m._id)) });
  });
  r.get('/:id/original', async (req, res) => {
    const m = await findMaterial(req.userId, idParam(req));
    if (!m.key) throw notFound('file');
    const heic = m.mime === 'image/heic';
    res.json({ url: await s.storage.presignDownload(heic ? `${m.key}.jpg` : m.key, { fileName: heic ? `${m.title}.jpg` : m.fileName || `${m.title}.txt`, mime: heic ? 'image/jpeg' : m.mime === 'text/plain' ? 'text/plain; charset=utf-8' : m.mime }) });
  });

  r.get('/:id/passages', async (req, res) => {
    const m = await findMaterial(req.userId, idParam(req));
    const passages = await PassageModel.find({ userId: req.userId, materialId: m._id }, { _id: 0, userId: 0, materialId: 0 }).sort({ index: 1 }).lean();
    res.json({ passages });
  });
  r.patch('/:id/passages/:index', async (req, res) => {
    const m = await findMaterial(req.userId, idParam(req));
    const index = parse(z.coerce.number().int().min(0), req.params.index), { text } = parse(editPassageSchema, req.body);
    const done = await PassageModel.updateOne({ userId: req.userId, materialId: m._id, index }, { $set: { text, edited: true } });
    if (!done.matchedCount) throw notFound('page');
    const all = await PassageModel.find({ userId: req.userId, materialId: m._id }, { text: 1 }).lean();
    await serverPatch('material', req.userId, m._id, { charCount: all.reduce((n, p) => n + p.text.length, 0), emptyPassages: all.filter((p) => !p.text.trim()).length });
    res.json({ ok: true });
  });
  r.post('/:id/reviewed', async (req, res) => {
    const m = await findMaterial(req.userId, idParam(req));
    if (m.status !== 'ready') throw new AppError(409, 'not_ready', 'This material is still being read.');
    await serverPatch('material', req.userId, m._id, { ocrReviewed: true });
    res.json({ ok: true });
  });
  r.delete('/:id', async (req, res) => {
    const { generated } = parse(deleteMaterialSchema, req.query);
    await deleteMaterial(s, req.userId, idParam(req), generated);
    res.status(204).end();
  });

  r.post('/ask', limitUser('ask', 60), async (req, res) => {
    const b = parse(askSchema, req.body);
    const gone = new AbortController();
    res.on('close', () => { if (!res.writableFinished) gone.abort(); });
    // Problems with access or limits throw here and become a normal error response.
    const events = await askMaterials(s, req.userId, b, gone.signal);
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' });
    for await (const e of events) res.write(`data: ${JSON.stringify(e)}\n\n`);
    res.end();
  });
  return r;
}
