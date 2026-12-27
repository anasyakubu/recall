import { Document, HeadingLevel, Packer, Paragraph } from 'docx';
import { PDFDocument } from 'pdf-lib';
import { beforeAll, describe, expect, it } from 'vitest';
import { MaterialModel, materialPrefix, PassageModel, readUsage, serverInsert, startExtraction, uuid, type Services } from '../src/index.js';
import type { LocalQueue } from '../src/index.js';
import { detectType } from '../src/extract/detect.js';
import { imageSize } from '../src/extract/image.js';
import { makeUser, sample, testServices } from './helpers.js';
import { bomb } from './zip.js';

let s: Services & { queue: LocalQueue };
let user: string;
beforeAll(async () => { s = await testServices(); user = await makeUser(); });

export async function upload(bytes: Uint8Array, name: string, o: { confirmPages?: boolean } = {}) {
  const id = uuid(), key = `${materialPrefix(user, id)}original`;
  await s.storage.put(key, bytes, '');
  await serverInsert('material', user, [{ _id: id, title: name, fileName: name, courseId: null, kind: null, size: bytes.length, status: 'queued', unitName: 'page', createdAt: Date.now(), deletedAt: null, key }]);
  await startExtraction(s, user, id, o);
  await s.queue.drain();
  return { m: (await MaterialModel.findById(id).lean())!, p: await PassageModel.find({ materialId: id }).sort({ index: 1 }).lean() };
}

describe('real sample files', () => {
  it('reads a text PDF page by page with headings', async () => {
    const { m, p } = await upload(await sample('cell-biology.pdf'), 'cells.pdf');
    expect(m).toMatchObject({ status: 'ready', kind: 'pdf', unitName: 'page', passageCount: 6, ocrPassages: 0, ocrReviewed: true });
    expect(p.map((x) => x.heading)).toEqual(['Cell structure', 'Mitochondria', 'Diffusion', 'Osmosis', 'Active transport', 'Cell division']);
    expect(p[3]!.label).toBe('Page 4');
    expect(p[3]!.text).toContain('through a partially permeable membrane');
    expect(m.topics).toHaveLength(6);
  });
  it('reads slides with titles, bullets, tables and speaker notes', async () => {
    const { m, p } = await upload(await sample('networks.pptx'), 'n.pptx');
    expect(m).toMatchObject({ status: 'ready', kind: 'pptx', unitName: 'slide', passageCount: 4 });
    expect(p[1]).toMatchObject({ label: 'Slide 2', heading: 'IP addresses' });
    expect(p[1]!.text).toContain('  - For example, IPv4');
    expect(p[1]!.text).toContain('IPv6 | 128');
    expect(p[1]!.text).toContain('Speaker notes:\nThe exam often asks');
    expect(p[2]!.text).not.toContain('Speaker notes');
  });
  it('reads a Word file by heading, with its table', async () => {
    const { m, p } = await upload(await sample('french-revolution.docx'), 'f.docx');
    expect(m).toMatchObject({ status: 'ready', kind: 'docx', unitName: 'section' });
    expect(p.map((x) => x.heading)).toEqual(['Causes', 'Key events', 'Results']);
    expect(p[2]!.text).toContain('1804 | Napoleon crowned');
  });
  it('recognizes a scanned PDF and waits for the text to be checked', async () => {
    const before = (await readUsage(s.env, user)).pages.used;
    const { m, p } = await upload(await sample('rivers-scanned.pdf'), 'r.pdf');
    expect(m).toMatchObject({ status: 'ready', kind: 'pdf', passageCount: 3, ocrPassages: 3, ocrReviewed: false });
    expect(p[1]!.text).toContain('Erosion is the wearing away');
    expect((await readUsage(s.env, user)).pages.used - before).toBe(3);
  });
  it.each(['economics-notes.jpg', 'economics-notes.heic'])('recognizes a photo: %s', async (f) => {
    const { m, p } = await upload(await sample(f), f);
    expect(m).toMatchObject({ status: 'ready', kind: 'image', ocrReviewed: false, unitName: 'photo' });
    expect(p[0]!.text).toContain('Equilibrium is the price');
    if (f.endsWith('heic')) expect(imageSize(await s.storage.get(`${m.key}.jpg`))!.width).toBeGreaterThan(1000);
  });
  it('reads Markdown', async () => {
    const { p } = await upload(await sample('photosynthesis.md'), 'p.md');
    expect(p.map((x) => x.heading)).toEqual(['Photosynthesis', 'Limiting factors', 'Equation']);
  });
  it('reads 100 slides and groups them into topics', async () => {
    const { m } = await upload(await sample('engineering-100-slides.pptx'), 'big.pptx');
    expect(m.passageCount).toBe(100);
    expect(m.topics.length).toBeLessThanOrEqual(20);
    expect(m.topics.at(-1)!.to).toBe(99);
  });
});

describe('files that cannot be used', () => {
  const fails = async (bytes: Uint8Array, code: string, name = 'x') => {
    const { m } = await upload(bytes, name);
    expect(m.status).toBe('failed');
    expect(m.error!.code).toBe(code);
    expect(m.error!.message.length).toBeGreaterThan(20);
  };
  it('empty', () => fails(new Uint8Array(0), 'empty_file'));
  it('corrupt PDF', () => fails(new TextEncoder().encode('%PDF-1.7\nthis is not really a pdf'), 'corrupt_file'));
  it('truncated pptx', async () => fails((await sample('networks.pptx')).slice(0, 9000), 'corrupt_file'));
  it('password-protected PDF', async () => fails(await sample('../packages/core/test/fixtures/locked.pdf'), 'password_protected'));
  it('password-protected Office file', () => fails(ole('EncryptedPackage'), 'password_protected'));
  it('old .ppt', async () => { await fails(ole('PowerPoint Document'), 'old_format'); });
  it('an executable named .pdf', () => fails(new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0, 4, 0, 0, 0, 0xff, 0xff, 0, 0]), 'unsupported_type', 'notes.pdf'));
  it('a plain zip', async () => fails(bomb({ name: 'hello.txt', size: 10 }), 'unsupported_type'));
  it('a zip bomb', () => fails(bomb({ name: 'ppt/presentation.xml', size: 60 * 1024 * 1024 }), 'unsafe_file'));
  it('a zip that lies about its size', () => fails(bomb({ name: 'word/document.xml', size: 50 * 1024 * 1024, claim: 1000 }), 'corrupt_file'));
  it('XML with entities', () => fails(bomb({ name: 'word/document.xml', text: '<!DOCTYPE x [<!ENTITY a "b">]><w:document/>' }), 'unsafe_file'));
  it('too many pages', async () => {
    const d = await PDFDocument.create(); for (let i = 0; i < 301; i++) d.addPage();
    await fails(await d.save(), 'too_many_pages');
  });
  it('no text at all', async () => { const d = await PDFDocument.create(); d.addPage(); await fails(await d.save(), 'no_text'); });
});

describe('details', () => {
  it('splits a Word file without headings into sections', async () => {
    const doc = new Document({ sections: [{ children: Array.from({ length: 30 }, (_, i) => new Paragraph(`Paragraph ${i}. ${'Some words about history. '.repeat(12)}`)) }] });
    const { p } = await upload(new Uint8Array(await Packer.toBuffer(doc)), 'long.docx');
    expect(p.length).toBeGreaterThan(1);
    expect(p.every((x) => x.text.length <= 3600)).toBe(true);
  });
  it('keeps a heading with the subheading under it', async () => {
    const doc = new Document({ sections: [{ children: [new Paragraph({ text: 'Part one', heading: HeadingLevel.HEADING_1 }), new Paragraph({ text: 'Detail', heading: HeadingLevel.HEADING_2 }), new Paragraph('Body text here.')] }] });
    const { p } = await upload(new Uint8Array(await Packer.toBuffer(doc)), 'h.docx');
    expect(p).toHaveLength(1);
    expect(p[0]!.text).toBe('Part one\n\nDetail\n\nBody text here.');
  });
  it('detects types from content only', async () => {
    expect(await detectType(await sample('economics-notes.heic'))).toEqual({ kind: 'image', format: 'heic' });
    expect(await detectType(new TextEncoder().encode('Just some notes'))).toEqual({ kind: 'text' });
  });
  it('asks before a scan uses most of the daily pages, then goes ahead', async () => {
    const few = await testServices({ OCR_DAILY_PAGES: '10' });
    s = few; user = await makeUser();
    const d = await PDFDocument.create(); const img = await d.embedJpg(await sample('economics-notes.jpg'));
    for (let i = 0; i < 8; i++) d.addPage([600, 600]).drawImage(img, { x: 0, y: 0, width: 600, height: 600 });
    const bytes = await d.save();
    const first = await upload(bytes, 'scan.pdf');
    expect(first.m.error).toMatchObject({ code: 'confirm_pages', retryable: true });
    expect((await readUsage(s.env, user)).pages.used).toBe(0);
    const second = await upload(bytes, 'scan.pdf', { confirmPages: true });
    expect(second.m.status).toBe('ready');
    const third = await upload(bytes, 'scan.pdf', { confirmPages: true });
    expect(third.m.error!.code).toBe('page_limit');
    expect((await readUsage(s.env, user)).pages.used).toBe(8);
  });
});

function ole(stream: string) {
  const b = Buffer.alloc(2048); Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(b); Buffer.from(stream, 'utf16le').copy(b, 1024);
  return new Uint8Array(b);
}
