import { XMLParser } from 'fast-xml-parser';
import { JobError } from '../errors.js';
import { readOffice } from './detect.js';
import { splitLong, type RawPassage } from './shape.js';

type Node = Record<string, unknown>;
const parser = new XMLParser({ preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: '', trimValues: false, parseTagValue: false, parseAttributeValue: false, htmlEntities: true });
function parse(xml: string): Node[] {
  try { return parser.parse(xml) as Node[]; } catch { throw new JobError('corrupt_file', 'This file is damaged and cannot be opened. Export it again and upload the new copy.'); }
}
const tag = (n: Node) => Object.keys(n).find((k) => k !== ':@') ?? '';
const kids = (n: Node): Node[] => { const v = n[tag(n)]; return Array.isArray(v) ? (v as Node[]) : []; };
const attr = (n: Node, name: string): string | undefined => (n[':@'] as Record<string, string> | undefined)?.[name];
function* walk(nodes: Node[], stop?: (t: string) => boolean): Generator<Node> {
  for (const n of nodes) { yield n; if (!stop?.(tag(n))) yield* walk(kids(n), stop); }
}
const find = (nodes: Node[], name: string): Node | undefined => { for (const n of walk(nodes)) if (tag(n) === name) return n; return undefined; };
const findAll = (nodes: Node[], name: string) => [...walk(nodes)].filter((n) => tag(n) === name);

function rels(xml: string | null, base: string): Map<string, { target: string; type: string }> {
  const out = new Map<string, { target: string; type: string }>();
  if (!xml) return out;
  for (const n of findAll(parse(xml), 'Relationship')) {
    if (attr(n, 'TargetMode') === 'External') continue;
    const raw = attr(n, 'Target') ?? '';
    const path: string[] = raw.startsWith('/') ? [] : base.split('/').slice(0, -1);
    for (const p of raw.replace(/^\//, '').split('/')) { if (p === '..') path.pop(); else if (p !== '.') path.push(p); }
    out.set(attr(n, 'Id') ?? '', { target: path.join('/'), type: (attr(n, 'Type') ?? '').split('/').pop() ?? '' });
  }
  return out;
}
const relsPath = (p: string) => p.replace(/([^/]+)$/, '_rels/$1.rels');

/* ---------- PowerPoint ---------- */
function drawingText(p: Node): string {
  let s = '';
  for (const n of walk(kids(p))) {
    if (tag(n) === 'a:t') s += kids(n).map((t) => String(t['#text'] ?? '')).join('');
    else if (tag(n) === 'a:br') s += '\n';
  }
  return s.replace(/[ \t]+/g, ' ').trim();
}
const bodyLines = (sp: Node) => findAll(kids(sp), 'a:p').map((p) => {
  const text = drawingText(p);
  const level = Number(attr(find(kids(p), 'a:pPr') ?? {}, 'lvl') ?? 0);
  return text ? `${'  '.repeat(Math.min(level, 4))}- ${text}` : '';
}).filter(Boolean);
const tableLines = (tbl: Node) => findAll(kids(tbl), 'a:tr').map((r) => findAll(kids(r), 'a:tc').map((c) => findAll(kids(c), 'a:p').map(drawingText).filter(Boolean).join(' ')).join(' | ')).filter((l) => l.replace(/[| ]/g, ''));

function slideText(xml: string): { title: string; lines: string[] } {
  let title = '';
  const lines: string[] = [];
  const visit = (nodes: Node[]) => {
    for (const n of nodes) {
      const t = tag(n);
      if (t === 'p:sp') {
        const ph = attr(find(kids(n), 'p:ph') ?? {}, 'type');
        if (ph === 'sldNum' || ph === 'dt' || ph === 'ftr') continue;
        if ((ph === 'title' || ph === 'ctrTitle') && !title) title = findAll(kids(n), 'a:p').map(drawingText).filter(Boolean).join(' ');
        else lines.push(...bodyLines(n));
      } else if (t === 'a:tbl') lines.push(...tableLines(n));
      else visit(kids(n));
    }
  };
  visit(parse(xml));
  return { title, lines };
}

export async function extractPptx(bytes: Uint8Array, maxPages: number): Promise<RawPassage[]> {
  const zip = await readOffice(bytes);
  const main = 'ppt/presentation.xml';
  const r = rels(await zip.text(relsPath(main)), main);
  const slides = findAll(parse((await zip.text(main)) ?? ''), 'p:sldId').map((n) => r.get(attr(n, 'r:id') ?? '')?.target).filter((t): t is string => Boolean(t));
  if (!slides.length) throw new JobError('empty_file', 'This presentation has no slides.');
  if (slides.length > maxPages) throw new JobError('too_many_pages', `This presentation has ${slides.length} slides. The limit is ${maxPages}. Split it and upload the parts.`);
  const out: RawPassage[] = [];
  for (const [i, path] of slides.entries()) {
    const xml = await zip.text(path);
    const { title, lines } = xml ? slideText(xml) : { title: '', lines: [] };
    const notesPath = [...rels(await zip.text(relsPath(path)), path).values()].find((x) => x.type === 'notesSlide')?.target;
    const notesXml = notesPath ? await zip.text(notesPath) : null;
    const notes = notesXml
      ? findAll(parse(notesXml), 'p:sp').filter((sp) => attr(find(kids(sp), 'p:ph') ?? {}, 'type') === 'body').flatMap((sp) => findAll(kids(sp), 'a:p').map(drawingText)).filter(Boolean).join('\n') : '';
    const text = [title, lines.join('\n'), notes && `Speaker notes:\n${notes}`].filter(Boolean).join('\n\n');
    out.push({ label: `Slide ${i + 1}`, heading: title || lines[0]?.replace(/^\s*- /, '').slice(0, 100) || '', text, source: 'text' });
  }
  return out;
}

/* ---------- Word ---------- */
export async function extractDocx(bytes: Uint8Array, maxPages: number): Promise<RawPassage[]> {
  const zip = await readOffice(bytes);
  const pages = Number(/<Pages>(\d+)<\/Pages>/.exec((await zip.text('docProps/app.xml')) ?? '')?.[1] ?? 0);

  const levels = new Map<string, number>();
  const styles = await zip.text('word/styles.xml');
  if (styles) for (const s of findAll(parse(styles), 'w:style')) {
    const name = (attr(find(kids(s), 'w:name') ?? {}, 'w:val') ?? '').toLowerCase();
    const outline = attr(find(kids(s), 'w:outlineLvl') ?? {}, 'w:val');
    const level = /^heading (\d)/.exec(name)?.[1] ?? (name === 'title' ? '1' : outline !== undefined ? String(Number(outline) + 1) : undefined);
    if (level) levels.set(attr(s, 'w:styleId') ?? '', Number(level));
  }

  const blocks: { text: string; level: number; pageBreak: boolean }[] = [];
  const paraText = (p: Node) => {
    let s = '';
    for (const n of walk(kids(p), (t) => t === 'w:del' || t === 'w:instrText')) {
      const t = tag(n);
      if (t === 'w:t') s += kids(n).map((x) => String(x['#text'] ?? '')).join('');
      else if (t === 'w:tab') s += ' ';
      else if (t === 'w:br') s += '\n';
      else if (t === 'm:t') s += kids(n).map((x) => String(x['#text'] ?? '')).join('');
    }
    return s.replace(/[ \t]+/g, ' ').trim();
  };
  const visit = (nodes: Node[]) => {
    for (const n of nodes) {
      const t = tag(n);
      if (t === 'w:p') {
        const styleId = attr(find(kids(n), 'w:pStyle') ?? {}, 'w:val') ?? '';
        const breaks = findAll(kids(n), 'w:lastRenderedPageBreak').length > 0 || findAll(kids(n), 'w:br').some((b) => attr(b, 'w:type') === 'page');
        const list = find(kids(n), 'w:numPr') ? '- ' : '';
        const text = paraText(n);
        blocks.push({ text: text && list + text, level: text ? levels.get(styleId) ?? 0 : 0, pageBreak: breaks });
      } else if (t === 'w:tbl') {
        const rows = findAll(kids(n), 'w:tr').map((r) => findAll(kids(r), 'w:tc').map((c) => findAll(kids(c), 'w:p').map(paraText).filter(Boolean).join(' ')).join(' | ')).filter((l) => l.replace(/[| ]/g, ''));
        blocks.push({ text: rows.join('\n'), level: 0, pageBreak: false });
      } else visit(kids(n));
    }
  };
  visit(parse((await zip.text('word/document.xml')) ?? ''));

  const words = blocks.reduce((n, b) => n + b.text.split(/\s+/).filter(Boolean).length, 0);
  const count = Math.max(pages, Math.ceil(words / 500));
  if (count > maxPages) throw new JobError('too_many_pages', `This document has about ${count} pages. The limit is ${maxPages}. Split it and upload the parts.`);

  const useBreaks = !blocks.some((b) => b.level > 0 && b.level <= 3) && blocks.some((b) => b.pageBreak);
  const parts: { heading: string; text: string }[] = [];
  let cur: { heading: string; lines: string[] } = { heading: '', lines: [] };
  const flush = () => { if (cur.lines.length) parts.push({ heading: cur.heading, text: cur.lines.join('\n\n') }); };
  for (const b of blocks) {
    const heading = b.level > 0 && b.level <= 3;
    if (heading || (useBreaks && b.pageBreak)) { flush(); cur = { heading: heading ? b.text : '', lines: [] }; }
    if (b.text) cur.lines.push(b.text);
  }
  flush();
  return splitLong(mergeBare(parts));
}

/** A heading directly followed by a subheading joins the part below it. */
function mergeBare(parts: { heading: string; text: string }[]) {
  const out: { heading: string; text: string }[] = [];
  let carry = '';
  for (const p of parts) {
    if (p.heading && p.text === p.heading) { carry += `${p.text}\n\n`; continue; }
    out.push({ heading: p.heading, text: carry + p.text }); carry = '';
  }
  if (carry) out.push({ heading: carry.trim().split('\n')[0]!, text: carry.trim() });
  return out;
}
