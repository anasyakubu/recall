import type { MaterialKind } from '@recall/shared';
import yauzl from 'yauzl';
import { JobError } from '../errors.js';

export type Detected = { kind: Exclude<MaterialKind, 'image'> } | { kind: 'image'; format: 'jpeg' | 'png' | 'heic' };

const starts = (b: Uint8Array, ...sig: number[]) => sig.every((v, i) => b[i] === v);
const ascii = (b: Uint8Array, from: number, to: number) => Buffer.from(b.subarray(from, to)).toString('latin1');

/** Decides what a file is from its contents. The name and the browser's MIME type are only hints and are never trusted. */
export async function detectType(bytes: Uint8Array): Promise<Detected> {
  if (!bytes.length) throw new JobError('empty_file', 'This file is empty. Choose another one.');
  if (ascii(bytes, 0, 1024).includes('%PDF-')) return { kind: 'pdf' };
  if (starts(bytes, 0xff, 0xd8, 0xff)) return { kind: 'image', format: 'jpeg' };
  if (starts(bytes, 0x89, 0x50, 0x4e, 0x47)) return { kind: 'image', format: 'png' };
  if (ascii(bytes, 4, 8) === 'ftyp' && /hei[cxms]|hev[cxms]|mif1|msf1/.test(ascii(bytes, 8, 32))) return { kind: 'image', format: 'heic' };
  if (starts(bytes, 0xd0, 0xcf, 0x11, 0xe0)) {
    // Modern Office files are wrapped in this older container when they have a password.
    if (Buffer.from(bytes).includes(Buffer.from('EncryptedPackage', 'utf16le'))) throw new JobError('password_protected', 'This file has a password. Remove the password and upload it again.');
    throw new JobError('old_format', 'This is an older Office file. Open it, save it as .pptx, .docx or PDF, and upload that version.');
  }
  if (starts(bytes, 0x50, 0x4b)) {
    const names = new Set((await listZip(bytes)).map((e) => e.name));
    if (names.has('ppt/presentation.xml')) return { kind: 'pptx' };
    if (names.has('word/document.xml')) return { kind: 'docx' };
    throw new JobError('unsupported_type', 'Recall can read PDF, .pptx, .docx, text, Markdown and photos. This file is something else.');
  }
  if (looksLikeText(bytes)) return { kind: 'text' };
  throw new JobError('unsupported_type', 'Recall can read PDF, .pptx, .docx, text, Markdown and photos. This file is something else.');
}

export function decodeText(bytes: Uint8Array): string | null {
  if (starts(bytes, 0xff, 0xfe)) return new TextDecoder('utf-16le').decode(bytes);
  if (starts(bytes, 0xfe, 0xff)) return new TextDecoder('utf-16be').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { /* try an older encoding */ }
  return new TextDecoder('windows-1252').decode(bytes);
}
function looksLikeText(bytes: Uint8Array): boolean {
  const text = decodeText(bytes.subarray(0, 65_536 - (65_536 % 2)));
  if (!text) return false;
  const control = (text.match(/[\u0000-\u0008\u000b\u000e-\u001f\ufffd]/g) ?? []).length;
  return control / text.length < 0.005;
}

/* ---------- Zip reading with limits ---------- */
const MAX_ENTRIES = 10_000, MAX_TOTAL = 600 * 1024 * 1024, MAX_XML = 40 * 1024 * 1024, MAX_RATIO = 250;
const bomb = () => new JobError('unsafe_file', 'This file unpacks to an unusually large size, so Recall did not open it.');
const corrupt = () => new JobError('corrupt_file', 'This file is damaged and cannot be opened. Export it again and upload the new copy.');

interface ZipItem { name: string; size: number; entry: yauzl.Entry }
function openZip(bytes: Uint8Array): Promise<yauzl.ZipFile> {
  return new Promise((ok, fail) => yauzl.fromBuffer(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), { lazyEntries: true, validateEntrySizes: true }, (e, z) => (e || !z ? fail(corrupt()) : ok(z))));
}
async function listZip(bytes: Uint8Array): Promise<ZipItem[]> {
  const zip = await openZip(bytes);
  if (zip.entryCount > MAX_ENTRIES) throw bomb();
  return new Promise((ok, fail) => {
    const out: ZipItem[] = []; let total = 0;
    zip.on('error', () => fail(corrupt()));
    zip.on('end', () => ok(out));
    zip.on('entry', (entry: yauzl.Entry) => {
      total += entry.uncompressedSize;
      const ratio = entry.uncompressedSize / Math.max(1, entry.compressedSize);
      if (total > MAX_TOTAL || (entry.uncompressedSize > 5 * 1024 * 1024 && ratio > MAX_RATIO)) { fail(bomb()); return; }
      out.push({ name: entry.fileName, size: entry.uncompressedSize, entry });
      zip.readEntry();
    });
    zip.readEntry();
  });
}

export interface OfficeZip { names: string[]; text(name: string): Promise<string | null> }
export async function readOffice(bytes: Uint8Array): Promise<OfficeZip> {
  const items = await listZip(bytes);
  const zip = await openZip(bytes);
  const byName = new Map(items.map((i) => [i.name, i]));
  let unpacked = 0;
  return {
    names: [...byName.keys()],
    text(name) {
      const item = byName.get(name);
      if (!item) return Promise.resolve(null);
      if (item.size > MAX_XML) return Promise.reject(bomb());
      return new Promise((ok, fail) => zip.openReadStream(item.entry, (e, stream) => {
        if (e || !stream) { fail(corrupt()); return; }
        const parts: Buffer[] = []; let size = 0;
        stream.on('data', (c: Buffer) => {
          size += c.length; unpacked += c.length;
          // Sizes in the directory can lie, so count what really comes out.
          if (size > MAX_XML || unpacked > MAX_TOTAL) { stream.destroy(); fail(bomb()); return; }
          parts.push(c);
        });
        stream.on('error', () => fail(corrupt()));
        stream.on('end', () => {
          const xml = Buffer.concat(parts).toString('utf8');
          if (/<!DOCTYPE|<!ENTITY/i.test(xml)) fail(new JobError('unsafe_file', 'This file contains content that Recall does not open.'));
          else ok(xml);
        });
      }));
    },
  };
}
