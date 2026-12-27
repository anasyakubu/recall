import { estimateTokens, keywords, type AskContent, type AskEvent, type MaterialScope, type SourceRef } from '@recall/shared';
import { AIError, aiErrorMessage } from '../ai/types.js';
import { uuid } from '../crypto.js';
import type { Services } from '../services.js';
import { serverInsert } from '../sync.js';
import { adjustUsage, reserveUsage } from '../usage.js';
import { loadPassages, type PlanPassage } from './plan.js';
import { askPrompt, defuse, passageBlock } from './prompts.js';

const WHOLE = 60_000, MAX_OUT = 1500;

/** BM25: ranks passages by how well they match the question. */
export function rankPassages(question: string, passages: readonly PlanPassage[], maxChars: number): PlanPassage[] {
  const docs = passages.map((p) => keywords(`${p.heading} ${p.text}`));
  const avg = docs.reduce((n, d) => n + d.length, 0) / Math.max(1, docs.length);
  const terms = [...new Set(keywords(question))];
  const idf = new Map(terms.map((t) => { const n = docs.filter((d) => d.includes(t)).length; return [t, Math.log(1 + (docs.length - n + 0.5) / (n + 0.5))]; }));
  const scored = passages.map((p, i) => {
    const d = docs[i]!;
    const score = terms.reduce((sum, t) => { const f = d.filter((w) => w === t).length; return sum + (idf.get(t)! * f * 2.2) / (f + 1.2 * (0.25 + (0.75 * d.length) / avg)); }, 0);
    return { p, score };
  }).sort((a, b) => b.score - a.score || a.p.id - b.p.id);
  const out: PlanPassage[] = []; let size = 0;
  for (const { p } of scored) { if (out.length && size + p.text.length > maxChars) break; out.push(p); size += p.text.length; }
  return out.sort((a, b) => a.id - b.id);
}

/** The sentence in a passage that is closest to what the answer says. */
function bestQuote(claim: string, p: PlanPassage): string {
  const want = new Set(keywords(claim));
  let best = '', top = -1;
  for (const s of p.text.split(/(?<=[.!?])\s+|\n+/).map((x) => x.replace(/^[-*•\s]+/, '').trim()).filter((x) => x.length > 8)) {
    const score = keywords(s).filter((w) => want.has(w)).length;
    if (score > top) { best = s; top = score; }
  }
  return (best || p.text.trim()).slice(0, 400);
}

/** Turns the model's passage ids into numbered citations while the text is still arriving. */
export class CitationWriter {
  answer = '';
  found = true;
  readonly citations: SourceRef[] = [];
  private buffer = '';
  private started = false;
  private numbers = new Map<number, number>();
  constructor(private passages: ReadonlyMap<number, PlanPassage>) {}

  push(text: string, last = false): string {
    this.buffer += text;
    if (!this.started) {
      const lead = this.buffer.trimStart();
      if (!last && lead.length < 12 && 'NOT_FOUND'.startsWith(lead.slice(0, 9))) return '';
      if (lead.startsWith('NOT_FOUND')) { this.found = false; this.buffer = lead.slice(9).replace(/^[\s:.,-]+/, ''); } else this.buffer = lead;
      this.started = true;
    }
    let ready = this.buffer;
    // Hold back a marker that is still incomplete.
    const open = last ? -1 : ready.lastIndexOf('[');
    if (open >= 0) {
      const from = ready[open - 1] === '[' ? open - 1 : open;
      if (/^\[{1,2}[\d,\s]*\]?$/.test(ready.slice(from))) ready = ready.slice(0, from);
    }
    this.buffer = this.buffer.slice(ready.length);
    const out = ready.replace(/\[\[([\d,\s]+)\]\]/g, (whole, ids: string, at: number) => ids.split(',').map((x) => this.cite(Number(x), this.answer + ready.slice(0, at))).join('') || (whole && ''));
    this.answer += out;
    return out;
  }
  private cite(id: number, before: string): string {
    const p = this.passages.get(id);
    if (!p?.materialId) return '';
    let n = this.numbers.get(id);
    if (!n) {
      const claim = before.replace(/\[\[\d+\]\]/g, '').trim().split(/(?<=[.!?])\s+/).at(-1) ?? '';
      this.citations.push({ materialId: p.materialId, passage: p.index, label: p.label, quote: bestQuote(claim, p) });
      n = this.citations.length; this.numbers.set(id, n);
    }
    return `[[${n}]]`;
  }
}

/** Checks access and limits first, so that problems become normal error responses. Then streams the answer. */
export async function askMaterials(s: Services, userId: string, input: { question: string; materials: MaterialScope[] }, signal?: AbortSignal): Promise<AsyncGenerator<AskEvent>> {
  const { passages } = await loadPassages(userId, input.materials);
  const total = passages.reduce((n, p) => n + p.text.length, 0);
  const chosen = total <= WHOLE ? passages : rankPassages(input.question, passages, WHOLE);
  const prompt = `${passageBlock(chosen)}\n\n<question>\n${defuse(input.question)}\n</question>`;
  const reserved = estimateTokens(prompt.length + askPrompt.length) + 500;
  const day = await reserveUsage(s.env, userId, 'ai', reserved);

  return (async function* () {
    let spent = 0;
    const writer = new CitationWriter(new Map(chosen.map((p) => [p.id, p])));
    try {
      for await (const text of s.ai.stream({ userId, task: 'ask' }, { system: askPrompt, input: prompt, tier: 'fast', maxOutputTokens: MAX_OUT, signal }, (u) => { spent += u.inputTokens + u.outputTokens; })) {
        const out = writer.push(text);
        if (out) yield { type: 'text', text: out } satisfies AskEvent;
      }
      const rest = writer.push('', true);
      if (rest) yield { type: 'text', text: rest } satisfies AskEvent;
      if (!writer.answer.trim()) throw new AIError('invalid_output', 'mock', 'empty answer');
      const id = uuid();
      const content: AskContent = { kind: 'ask', question: input.question, answer: writer.answer.trim(), found: writer.found, citations: writer.citations };
      await serverInsert('artifact', userId, [{ _id: id, title: input.question.slice(0, 200), deletedAt: null, kind: 'ask', materialIds: [...new Set(input.materials.map((m) => m.materialId))], content, skipped: [], jobId: null, createdAt: Date.now() }]);
      yield { type: 'done', artifactId: id } satisfies AskEvent;
    } catch (e) {
      if (e instanceof AIError) { if (e.kind !== 'aborted') yield { type: 'error', code: `ai_${e.kind}`, message: aiErrorMessage(e.kind) } satisfies AskEvent; }
      else { s.log.error({ err: e }, 'ask failed'); yield { type: 'error', code: 'internal', message: 'Something went wrong. Try again.' } satisfies AskEvent; }
    } finally { await adjustUsage(userId, day, 'ai', spent - reserved); }
  })();
}
