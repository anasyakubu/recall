import type { MaterialServerFields, Passage } from '@recall/shared';
import { sha256 } from '../crypto.js';
import { AppError, ContinueLater, JobError } from '../errors.js';
import { MaterialModel, PassageModel, type JobRecord } from '../models.js';
import type { Services } from '../services.js';
import { serverPatch } from '../sync.js';
import { adjustUsage, readUsage, reserveUsage } from '../usage.js';
import { decodeText, detectType } from './detect.js';
import { prepareImage } from './image.js';
import { extractDocx, extractPptx } from './office.js';
import { extractPdf, splitPages } from './pdf.js';
import { detectTopics, extractPlain, type RawPassage } from './shape.js';

const OCR_CONCURRENCY = 4;

export async function runExtract(s: Services, job: JobRecord, ctx: { remainingMs(): number }): Promise<Record<string, unknown>> {
  const { userId } = job, materialId = job.materialIds[0]!;
  const m = await MaterialModel.findOne({ _id: materialId, userId, deletedAt: null }).lean();
  if (!m?.key || m.status === 'ready') return {};
  let progress = 0;
  const report = async (done: number, total: number, force = false) => {
    if (!force && Date.now() - progress < 1500) return;
    progress = Date.now();
    await serverPatch('material', userId, materialId, { status: 'reading', progress: { done, total } });
  };
  await report(0, 0, true);

  const bytes = await s.storage.get(m.key).catch(() => { throw new JobError('missing_file', 'The uploaded file is missing. Upload it again.'); });
  if (bytes.length > s.env.MAX_FILE_MB * 1024 * 1024) throw new JobError('too_large', `This file is larger than ${s.env.MAX_FILE_MB} MB. Compress it or split it into parts.`);
  const detected = await detectType(bytes);
  const hash = sha256(bytes);

  let raw: RawPassage[];
  let unitName: MaterialServerFields['unitName'] = 'section';
  /** Gives the image or single-page PDF to recognize, by passage index. */
  const scans = new Map<number, () => Promise<Uint8Array>>();
  switch (detected.kind) {
    case 'pdf': {
      unitName = 'page';
      const pages = await extractPdf(bytes, s.env.MAX_PAGES, (d, t) => report(d, t));
      const cut = pages.some((p) => p.needsOcr) ? await splitPages(bytes).catch(() => { throw new JobError('corrupt_file', 'Recall could not open the scanned pages in this PDF. Export it again and upload the new copy.'); }) : null;
      pages.forEach((p, i) => { if (p.needsOcr) scans.set(i, () => cut!(i + 1)); });
      raw = pages;
      break;
    }
    case 'pptx': unitName = 'slide'; raw = await extractPptx(bytes, s.env.MAX_PAGES); break;
    case 'docx': raw = await extractDocx(bytes, s.env.MAX_PAGES); break;
    case 'text': {
      raw = extractPlain(decodeText(bytes) ?? '');
      const pages = Math.ceil(raw.reduce((n, p) => n + p.text.length, 0) / 3000);
      if (pages > s.env.MAX_PAGES) throw new JobError('too_many_pages', `This text is about ${pages} pages long. The limit is ${s.env.MAX_PAGES}. Split it and upload the parts.`);
      break;
    }
    case 'image': {
      unitName = 'photo';
      const image = await prepareImage(bytes, detected.format);
      if (detected.format === 'heic') await s.storage.put(`${m.key}.jpg`, image, 'image/jpeg');
      raw = [{ label: 'Photo', heading: '', text: '', source: 'ocr' }];
      scans.set(0, async () => image);
    }
  }

  if (scans.size) await recognize();

  async function recognize() {
    // Pages recognized before an interruption are already stored, and are not paid for again.
    for (const p of await PassageModel.find({ userId, materialId, source: 'ocr' }).lean()) {
      if (scans.delete(p.index)) { raw[p.index]!.text = p.text; }
    }
    const total = scans.size;
    if (!total) return;
    const { pages } = await readUsage(s.env, userId);
    const left = Math.max(0, pages.limit - pages.used);
    if (total > 5 && total <= left && total > left / 2 && !job.input.confirmPages) {
      throw new JobError('confirm_pages', `This file has ${total} scanned pages. Reading them uses most of the ${left} you have left today.`, true);
    }
    let day: string;
    try { day = await reserveUsage(s.env, userId, 'pages', total); }
    catch (e) { if (e instanceof AppError) throw new JobError(e.code, `This file has ${total} scanned pages, and you have ${left} left today. Try again tomorrow, or upload fewer pages.`, true); throw e; }
    let done = 0, failure: unknown = null;
    const todo = [...scans];
    await Promise.all(Array.from({ length: Math.min(OCR_CONCURRENCY, total) }, async () => {
      for (;;) {
        if (failure) return;
        if (ctx.remainingMs() < 60_000) { failure ??= new ContinueLater(); return; }
        const next = todo.shift();
        if (!next) return;
        const [index, load] = next;
        try {
          const text = (await s.ocr.recognize({ bytes: await load(), page: index + 1, fileHash: hash })).trim();
          raw[index]!.text = text;
          await PassageModel.updateOne({ materialId, index }, { $set: { userId, ...raw[index], heading: '', source: 'ocr', edited: false } }, { upsert: true });
          done++;
          await report(done, total);
        } catch (e) { failure ??= e; return; }
      }
    }));
    if (failure) {
      await adjustUsage(userId, day, 'pages', done - total);
      if (failure instanceof ContinueLater) throw failure;
      s.log.error({ err: failure, jobId: job._id }, 'text recognition failed');
      throw new JobError('ocr_failed', 'Recall could not recognize the text in this file. Try again in a few minutes.', true);
    }
  }

  const passages: Passage[] = raw.map((p, index) => ({ index, label: p.label, heading: p.heading, text: p.text.slice(0, 50_000), source: p.source, edited: false }));
  const readable = passages.filter((p) => p.text.trim());
  if (!readable.length) {
    await PassageModel.deleteMany({ userId, materialId });
    throw new JobError('no_text', detected.kind === 'image' ? 'Recall found no text in this photo. Take it again in better light, closer to the page.' : 'Recall found no text in this file.');
  }
  await PassageModel.bulkWrite(passages.map((p) => ({ replaceOne: { filter: { materialId, index: p.index }, replacement: { ...p, userId, materialId }, upsert: true } })));
  await PassageModel.deleteMany({ userId, materialId, index: { $gte: passages.length } });
  const ocrPassages = passages.filter((p) => p.source === 'ocr').length;
  await serverPatch('material', userId, materialId, {
    kind: detected.kind, status: 'ready', progress: null, error: null, unitName, passageCount: passages.length, charCount: readable.reduce((n, p) => n + p.text.length, 0),
    ocrPassages, ocrReviewed: ocrPassages === 0, emptyPassages: passages.length - readable.length, topics: detectTopics(passages), sha256: hash,
  });
  // The material may have been deleted while it was being read.
  if (!(await MaterialModel.exists({ _id: materialId, userId, deletedAt: null }))) await PassageModel.deleteMany({ userId, materialId });
  return {};
}
