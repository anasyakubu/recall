import { PDFDocument } from 'pdf-lib';
import { extractTextItems, getDocumentProxy, inspectPages } from 'unpdf';
import { JobError } from '../errors.js';
import type { RawPassage } from './shape.js';

export interface PdfPage extends RawPassage { needsOcr: boolean }

/** A page is readable when it has a fair amount of text that is not mostly unmapped symbols. */
export function usableText(text: string): boolean {
  const chars = text.replace(/\s/g, '');
  if (chars.length < 20) return false;
  const bad = (chars.match(/[\uFFFD\uE000-\uF8FF\u0000-\u001f]/g) ?? []).length;
  return bad / chars.length < 0.25;
}

export async function extractPdf(bytes: Uint8Array, maxPages: number, onProgress?: (done: number, total: number) => Promise<void>): Promise<PdfPage[]> {
  let doc: Awaited<ReturnType<typeof getDocumentProxy>>;
  try { doc = await getDocumentProxy(bytes.slice()); }
  catch (e) {
    if ((e as Error).name === 'PasswordException') throw new JobError('password_protected', 'This PDF has a password. Remove the password and upload it again.');
    throw new JobError('corrupt_file', 'This PDF is damaged and cannot be opened. Export it again and upload the new copy.');
  }
  try {
    const total = doc.numPages;
    if (total > maxPages) throw new JobError('too_many_pages', `This PDF has ${total} pages. The limit is ${maxPages}. Split it and upload the parts.`);
    const out: PdfPage[] = [];
    const STEP = 10;
    for (let from = 1; from <= total; from += STEP) {
      const pages = Array.from({ length: Math.min(STEP, total - from + 1) }, (_, i) => from + i);
      const [{ items }, info] = await Promise.all([extractTextItems(doc, { pages }), inspectPages(doc, { pages })]);
      pages.forEach((page, i) => {
        const list = items[i] ?? [];
        const lines: { text: string; size: number }[] = [];
        let y: number | null = null, right = 0;
        for (const it of list) {
          if (!it.str.trim() && !it.hasEOL) { if (lines.length && !lines.at(-1)!.text.endsWith(' ')) lines.at(-1)!.text += ' '; continue; }
          const size = it.fontSize || it.height;
          if (y === null || Math.abs(it.y - y) > Math.max(2, size * 0.5)) {
            const gap = y === null ? 0 : Math.abs(it.y - y);
            if (y !== null && gap > size * 1.9) lines.push({ text: '', size: 0 });
            lines.push({ text: it.str, size });
          } else {
            const line = lines.at(-1)!;
            line.text += (it.x - right > size * 0.15 && !/\s$/.test(line.text) && !/^\s/.test(it.str) ? ' ' : '') + it.str;
            line.size = Math.max(line.size, size);
          }
          y = it.y; right = it.x + it.width;
        }
        const text = lines.map((l) => l.text.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
        const sizes = lines.filter((l) => l.text.trim()).flatMap((l) => Array<number>(Math.ceil(l.text.length / 10)).fill(l.size)).sort((a, b) => a - b);
        const body = sizes[Math.floor(sizes.length / 2)] ?? 0;
        const usable = usableText(text);
        const top = lines.filter((l) => l.text.trim()).slice(0, 6).find((l) => l.size > body * 1.15 && l.text.trim().length > 2);
        const needsOcr = !usable && (info.pages[i]?.imageCount ?? 0) > 0;
        out.push({ label: `Page ${page}`, heading: usable && top ? top.text.trim().slice(0, 120) : '', text: needsOcr ? '' : text, source: needsOcr ? 'ocr' : 'text', needsOcr });
      });
      await onProgress?.(Math.min(total, from + STEP - 1), total);
    }
    return out;
  } finally { await doc.loadingTask.destroy().catch(() => undefined); }
}

/** Cuts single pages out of a PDF so that each can be sent for text recognition alone. */
export async function splitPages(bytes: Uint8Array): Promise<(page: number) => Promise<Uint8Array>> {
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
  return async (page) => {
    const one = await PDFDocument.create();
    one.addPage((await one.copyPages(src, [page - 1]))[0]!);
    return one.save();
  };
}
