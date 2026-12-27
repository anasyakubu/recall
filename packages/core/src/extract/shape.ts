import type { MaterialTopic } from '@recall/shared';

export interface RawPassage { label: string; heading: string; text: string; source: 'text' | 'ocr' }
export const MAX_SECTION = 3500;

/** Cuts long parts at paragraph ends, and numbers the result as sections. */
export function splitLong(parts: { heading: string; text: string }[], max = MAX_SECTION): RawPassage[] {
  const out: RawPassage[] = [];
  const push = (heading: string, text: string) => out.push({ label: `Section ${out.length + 1}`, heading, text: text.trim(), source: 'text' });
  for (const p of parts) {
    let buf = '';
    for (const para of p.text.split(/\n{2,}/).flatMap((x) => (x.length > max ? x.match(new RegExp(`[\\s\\S]{1,${max}}(?:\\s|$)|[\\s\\S]{1,${max}}`, 'g')) ?? [] : [x]))) {
      if (buf && buf.length + para.length > max) { push(p.heading, buf); buf = ''; }
      buf += (buf ? '\n\n' : '') + para;
    }
    if (buf.trim()) push(p.heading, buf);
  }
  return out;
}

export function extractPlain(text: string): RawPassage[] {
  const clean = text.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
  const parts: { heading: string; text: string }[] = [];
  let cur = { heading: '', lines: [] as string[] }, fenced = false;
  const flush = () => { const t = cur.lines.join('\n').trim(); if (t) parts.push({ heading: cur.heading, text: t }); };
  for (const line of clean.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const h = !fenced && /^#{1,3}\s+(.+?)\s*#*$/.exec(line);
    if (h) { flush(); cur = { heading: h[1]!, lines: [h[1]!, ''] }; } else cur.lines.push(line);
  }
  flush();
  return splitLong(parts);
}

const MAX_TOPICS = 20;
/** Topics are runs of passages under the same heading. Long lists are joined so that they stay easy to pick from. */
export function detectTopics(passages: { heading: string; text: string }[]): MaterialTopic[] {
  const runs: MaterialTopic[] = [];
  passages.forEach((p, i) => {
    const prev = runs.at(-1);
    if (prev && (!p.heading || p.heading === prev.title)) prev.to = i;
    else if (p.heading) runs.push({ title: p.heading.slice(0, 120), from: runs.length ? i : 0, to: i });
  });
  if (runs.length <= MAX_TOPICS) return runs;
  const size = Math.ceil(runs.length / MAX_TOPICS);
  const out: MaterialTopic[] = [];
  for (let i = 0; i < runs.length; i += size) {
    const g = runs.slice(i, i + size);
    out.push({ title: g.length > 1 ? `${g[0]!.title} to ${g.at(-1)!.title}`.slice(0, 160) : g[0]!.title, from: g[0]!.from, to: g.at(-1)!.to });
  }
  return out;
}
