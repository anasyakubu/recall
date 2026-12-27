import { keywords } from '@recall/shared';
import { AIError, type AIProvider, type GenerateRequest, type GenerateResult, type StreamPart, type StreamRequest } from './types.js';

interface P { id: number; label: string; text: string }
interface Fact { p: P; sentence: string; term: string | null; rest: string }

export function readPassages(input: string): P[] {
  return [...input.matchAll(/<passage id="(\d+)" label="([^"]*)">\n([\s\S]*?)\n<\/passage>/g)].map((m) => ({ id: Number(m[1]), label: m[2]!, text: m[3]! }));
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function facts(ps: P[]): Fact[] {
  const out: Fact[] = [];
  for (const p of ps) {
    const list: Fact[] = [];
    for (const raw of p.text.split(/(?<=[.!?])\s+|\n+/)) {
      const sentence = raw.replace(/^[-*•\d.)\s]+/, '').trim();
      if (sentence.length < 25 || sentence.length > 400) continue;
      const m = /^(?:(?:The|A|An)\s+)?([\p{L}][\p{L}\p{N}' -]{1,48}?)\s+(?:is|are|was|were|means|refers to)\s+(.{12,})$/u.exec(sentence);
      list.push({ p, sentence, term: m && !/^(it|this|that|there|these|those|they|he|she|we|you)$/i.test(m[1]!) ? m[1]! : null, rest: m?.[2] ?? '' });
    }
    out.push(...list);
  }
  // One fact from each passage in turn, so that a short list still covers the whole section.
  const byPassage = new Map<number, Fact[]>();
  for (const f of out) (byPassage.get(f.p.id) ?? byPassage.set(f.p.id, []).get(f.p.id)!).push(f);
  const round: Fact[] = [];
  for (let i = 0; round.length < out.length; i++) for (const l of byPassage.values()) if (l[i]) round.push(l[i]!);
  return round;
}
const longest = (s: string) => (s.match(/[\p{L}\p{N}-]+/gu) ?? []).reduce((a, b) => (b.length > a.length ? b : a), '');

/** Development and tests only. Builds plausible study items from the text itself, and always gives the same answer. */
export class MockProvider implements AIProvider {
  readonly name = 'mock' as const;
  constructor(private delayMs = Number(process.env.MOCK_AI_DELAY_MS ?? 0)) {}

  async generate<T>(r: GenerateRequest<T>): Promise<GenerateResult<T>> {
    if (this.delayMs) await new Promise((res) => setTimeout(res, this.delayMs));
    const spec = JSON.parse(/<task>([\s\S]*?)<\/task>/.exec(r.input)?.[1] ?? '{}') as { items?: number; cardTypes?: string[]; questionTypes?: string[] };
    const n = spec.items ?? 5;
    const passages = readPassages(r.input);
    const all = facts(passages);
    const topic = (f: Fact) => f.p.text.split('\n')[0]!.slice(0, 60) || f.p.label;
    let data: unknown;
    if (r.name === 'flashcards') {
      const types = spec.cardTypes ?? ['basic'];
      data = { cards: all.slice(0, n).map((f, i) => {
        const word = longest(f.sentence);
        const type = f.term && types.includes('basic') ? 'basic' : f.term && types.includes('reversed') && i % 2 ? 'reversed' : types.includes('cloze') ? 'cloze' : types[0];
        if (type === 'cloze') return { type, front: f.sentence.replace(word, `{{c1::${word}}}`), back: '', topic: topic(f), passage: f.p.id, quote: f.sentence };
        return f.term ? { type, front: `What ${/s$/.test(f.term) && !/ss$|is$|us$/.test(f.term) ? 'are' : 'is'} ${f.term.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}?`, back: cap(f.rest), topic: topic(f), passage: f.p.id, quote: f.sentence }
          : { type, front: `Complete: ${f.sentence.replace(word, '____')}`, back: word, topic: topic(f), passage: f.p.id, quote: f.sentence };
      }) };
    } else if (r.name === 'quiz') {
      const types = spec.questionTypes ?? ['choice'];
      const words = [...new Set(all.map((f) => longest(f.sentence)))];
      data = { questions: all.slice(0, n).map((f, i) => {
        const type = types[i % types.length];
        const word = longest(f.sentence);
        const base = { topic: topic(f), passage: f.p.id, quote: f.sentence, explanation: f.sentence, accepted: [] as string[] };
        if (type === 'boolean') return { type, prompt: f.sentence, options: ['True', 'False'], answer: 'True', ...base };
        if (type === 'typed') return { type, prompt: `Fill in the missing word: ${f.sentence.replace(word, '____')}`, options: [], answer: word, ...base };
        const others = words.filter((w) => w.toLowerCase() !== word.toLowerCase()).slice(i % Math.max(1, words.length - 3)).slice(0, 3);
        const options = [...others, ...['None of these words', 'Not stated', 'Both of the above']].slice(0, 3);
        options.splice(i % 4, 0, word);
        return { type: 'choice', prompt: `Which word completes this? ${f.sentence.replace(word, '____')}`, options, answer: word, ...base };
      }) };
    } else if (r.name === 'summary') {
      data = { sections: passages.map((p) => ({ heading: p.text.split('\n')[0]!.slice(0, 80) || p.label, points: facts([p]).slice(0, 3).map((f) => ({ text: f.sentence, passage: p.id, quote: f.sentence })) })).filter((s) => s.points.length) };
    } else if (r.name === 'key_terms') {
      const terms = all.filter((f) => f.term);
      data = { terms: (terms.length ? terms : all.slice(0, 2)).slice(0, n).map((f) => ({ term: cap(f.term ?? longest(f.sentence)), definition: cap(f.rest || f.sentence), passage: f.p.id, quote: f.sentence })) };
    }
    const parsed = r.schema.safeParse(data);
    if (!parsed.success) throw new AIError('invalid_output', this.name, parsed.error.issues[0]?.message ?? 'schema');
    return { data: parsed.data, usage: { inputTokens: Math.ceil(r.input.length / 4), outputTokens: Math.ceil(JSON.stringify(data).length / 4) }, model: 'mock' };
  }

  async *stream(r: StreamRequest): AsyncIterable<StreamPart> {
    const question = /<question>\n([\s\S]*?)\n<\/question>/.exec(r.input)?.[1] ?? '';
    const q = new Set(keywords(question));
    const scored = facts(readPassages(r.input)).map((f) => ({ f, hits: keywords(f.sentence).filter((w) => q.has(w)).length })).filter((s) => s.hits >= Math.min(2, q.size)).sort((a, b) => b.hits - a.hits).slice(0, 2);
    const text = scored.length ? scored.map((s) => `${s.f.sentence} [[${s.f.p.id}]]`).join(' ') : 'NOT_FOUND This material does not cover that.';
    for (const piece of text.match(/\S+\s*/g) ?? []) {
      if (r.signal?.aborted) throw new AIError('aborted', this.name, 'aborted');
      await new Promise((res) => setTimeout(res, this.delayMs ? 25 : 0));
      yield { type: 'text', text: piece };
    }
    yield { type: 'end', usage: { inputTokens: Math.ceil(r.input.length / 4), outputTokens: Math.ceil(text.length / 4) }, model: 'mock' };
  }
}
