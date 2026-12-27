import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AnthropicProvider } from '../src/ai/anthropic.js';
import { OpenAIProvider } from '../src/ai/openai.js';
import { toStrictJsonSchema } from '../src/ai/schema.js';
import { AIService, type CallRecord } from '../src/ai/service.js';
import type { AIError, AIProvider, GenerateRequest } from '../src/ai/types.js';
import { cardsSchema, quizSchema, summarySchema, termsSchema } from '../src/generate/prompts.js';
import { anthropic, openai, type Recorded, type Wire } from './recorded/build.js';

const schema = z.object({ cards: z.array(z.object({ front: z.string().min(1).max(20), n: z.number().int() })).max(3) });
const req = (o: Partial<GenerateRequest<z.infer<typeof schema>>> = {}): GenerateRequest<z.infer<typeof schema>> => ({ name: 'flashcards', schema, system: 'SYS', input: 'INPUT', tier: 'main', maxOutputTokens: 500, ...o });
const good = JSON.stringify({ cards: [{ front: 'Q', n: 1 }] });
const info = { userId: 'u', task: 'cards' };

function replay(queue: Recorded[]) {
  const calls: { url: string; headers: Headers; body: Record<string, never> }[] = [];
  const f = vi.fn(async (url: unknown, init?: RequestInit) => {
    calls.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
    const r = queue.shift(); if (!r) throw new TypeError('fetch failed');
    if (r.hang) return new Promise<Response>((_, no) => init?.signal?.addEventListener('abort', () => no(init.signal!.reason)));
    return new Response(typeof r.body === 'string' ? r.body : JSON.stringify(r.body), { status: r.status, headers: r.headers });
  });
  return { fetch: f as unknown as typeof fetch, calls };
}
const make = (w: Wire, fetch: typeof globalThis.fetch, timeoutMs = 5000): AIProvider => new (w.name === 'openai' ? OpenAIProvider : AnthropicProvider)({ apiKey: 'sk-secret', models: { main: 'main-model', fast: 'fast-model' }, effort: 'medium', timeoutMs, fetch });

describe.each([openai, anthropic])('AIProvider contract: $name', (w) => {
  const setup = (queue: Recorded[], extra: Recorded[] | null = null, o = {}) => {
    const main = replay(queue), other = w === openai ? anthropic : openai, back = extra && replay(extra);
    const sleeps: number[] = [], records: CallRecord[] = [];
    const ai = new AIService({ primary: make(w, main.fetch), fallback: back ? make(other, back.fetch) : null, sleep: async (ms) => { sleeps.push(ms); }, random: () => 1, record: async (r) => { records.push(r); }, prices: { [w.name]: { main: { input: 2, output: 10 }, fast: { input: 1, output: 1 } } }, ...o });
    return { ai, main, back, sleeps, records };
  };
  const kind = async (p: Promise<unknown>) => p.then(() => 'ok', (e: AIError) => e.kind);

  it('returns validated data with usage, model and cost', async () => {
    const t = setup([w.json(good)]);
    let tokens = 0;
    expect(await t.ai.generate(info, req(), (u) => { tokens += u.inputTokens + u.outputTokens; })).toEqual({ cards: [{ front: 'Q', n: 1 }] });
    expect(tokens).toBe(160);
    expect(t.records).toMatchObject([{ provider: w.name, model: 'main-model-2026-11', usage: { inputTokens: 120, outputTokens: 40 }, outcome: 'ok' }]);
    expect(t.records[0]!.costUsd).toBeCloseTo(0.00064);
    expect(JSON.stringify(t.records)).not.toMatch(/INPUT|SYS|front/);
  });
  it('sends the documented request', async () => {
    const t = setup([w.json(good)]);
    await t.ai.generate(info, req());
    const { url, body, headers } = t.main.calls[0]!;
    const strict = toStrictJsonSchema(schema);
    if (w === openai) {
      expect(url).toBe('https://api.openai.com/v1/responses');
      expect(body).toEqual({ model: 'main-model', instructions: 'SYS', input: 'INPUT', max_output_tokens: 500, store: false, reasoning: { effort: 'medium' }, text: { format: { type: 'json_schema', name: 'flashcards', strict: true, schema: strict } } });
    } else {
      expect(url).toBe('https://api.anthropic.com/v1/messages');
      expect(headers.get('anthropic-version')).toBeTruthy();
      expect(body).toEqual({ model: 'main-model', max_tokens: 500, system: 'SYS', messages: [{ role: 'user', content: 'INPUT' }], output_config: { effort: 'medium', format: { type: 'json_schema', schema: strict } } });
    }
  });
  it('uses the fast model for the fast tier', async () => {
    const t = setup([w.stream(['Hi'])]);
    for await (const _ of t.ai.stream(info, { system: 'S', input: 'I', tier: 'fast', maxOutputTokens: 9 }));
    expect(t.main.calls[0]!.body.model).toBe('fast-model');
  });
  it('checks replies against the original schema, not only the simplified one', async () => {
    const t = setup([w.json(JSON.stringify({ cards: [{ front: 'x'.repeat(21), n: 1 }] })), w.json(good)]);
    expect(await kind(t.ai.generate(info, req()))).toBe('ok');
    expect(t.main.calls).toHaveLength(2);
  });
  it('asks once more after invalid output, then fails', async () => {
    const t = setup([w.json('not json'), w.json('{"cards":1}'), w.json(good)], [openai.json(good)]);
    expect(await kind(t.ai.generate(info, req()))).toBe('invalid_output');
    expect(t.main.calls).toHaveLength(2);
    expect(t.back!.calls).toHaveLength(0);
  });
  it.each([['refusal', () => w.refusal()], ['truncated', () => w.truncated()], ['billing', () => w.quota()], ['auth', () => w.badKey()], ['bad_request', () => w.badRequest()]] as const)('%s: one call, no retry, no fallback', async (want, r) => {
    const t = setup([r(), w.json(good)], [openai.json(good)]);
    expect(await kind(t.ai.generate(info, req()))).toBe(want);
    expect(t.main.calls).toHaveLength(1);
    expect(t.back!.calls).toHaveLength(0);
  });
  it('waits as long as retry-after says', async () => {
    const t = setup([w.rateLimited('7'), w.json(good)]);
    expect(await kind(t.ai.generate(info, req()))).toBe('ok');
    expect(t.sleeps[0]).toBeGreaterThanOrEqual(7000);
    expect(t.sleeps[0]).toBeLessThan(8000);
  });
  it('backs off further each time, then gives up', async () => {
    const t = setup([w.down(), w.down(), w.down(), w.json(good)]);
    expect(await kind(t.ai.generate(info, req()))).toBe('unavailable');
    expect(t.sleeps).toEqual([2000, 4000]);
  });
  it('reports a dropped connection and a timeout as temporary', async () => {
    expect(await kind(setup([]).ai.generate(info, req()))).toBe('unavailable');
    const { fetch } = replay([{ status: 200, body: '', hang: true }]);
    expect(await kind(make(w, fetch, 30).generate(req()))).toBe('timeout');
  });
  it('uses the fallback once, only after retries run out', async () => {
    const other = w === openai ? anthropic : openai;
    const t = setup([w.down(), w.rateLimited('1'), w.down()], [other.json(good)]);
    expect(await kind(t.ai.generate(info, req()))).toBe('ok');
    expect(t.main.calls).toHaveLength(3);
    expect(t.back!.calls).toHaveLength(1);
    expect(t.records.map((r) => r.provider)).toEqual([w.name, w.name, w.name, other.name]);
  });
  it('streams text and reports usage', async () => {
    const t = setup([w.stream(['Cells ', 'divide.'])]);
    const got: string[] = []; let out = 0;
    for await (const x of t.ai.stream(info, { system: 'S', input: 'I', tier: 'fast', maxOutputTokens: 9 }, (u) => { out = u.outputTokens; })) got.push(x);
    expect(got).toEqual(['Cells ', 'divide.']);
    expect(out).toBe(40);
  });
  it('never changes provider once text has been shown', async () => {
    const t = setup([w.streamBreaks(['Cells '])], [(w === openai ? anthropic : openai).stream(['Other'])]);
    const got: string[] = [];
    const run = (async () => { for await (const x of t.ai.stream(info, { system: 'S', input: 'I', tier: 'fast', maxOutputTokens: 9 })) got.push(x); })();
    expect(await kind(run)).toBe('unavailable');
    expect(got).toEqual(['Cells ']);
    expect(t.back!.calls).toHaveLength(0);
  });
  it('falls back for a stream that fails before any text', async () => {
    const t = setup([w.down(), w.down(), w.down()], [(w === openai ? anthropic : openai).stream(['Other'])]);
    const got: string[] = [];
    for await (const x of t.ai.stream(info, { system: 'S', input: 'I', tier: 'fast', maxOutputTokens: 9 })) got.push(x);
    expect(got).toEqual(['Other']);
  });
  it('treats a refused stream as a refusal', async () => {
    const t = setup([w.streamRefusal()], [openai.stream(['x'])]);
    expect(await kind((async () => { for await (const _ of t.ai.stream(info, { system: 'S', input: 'I', tier: 'fast', maxOutputTokens: 9 })); })())).toBe('refusal');
    expect(t.back!.calls).toHaveLength(0);
  });
  it('keeps keys and provider messages out of errors', async () => {
    for (const r of [w.badKey(), w.badRequest(), w.quota()]) {
      const e = await setup([r]).ai.generate(info, req()).catch((x: Error) => x) as Error;
      expect(`${e.message} ${e.stack}`).not.toContain('sk-secret');
    }
  });
  it('stops when the caller goes away', async () => {
    const c = new AbortController();
    const { fetch } = replay([{ status: 200, body: '', hang: true }]);
    const p = kind(make(w, fetch).generate(req({ signal: c.signal })));
    setTimeout(() => c.abort(), 10);
    expect(await p).toBe('aborted');
  });
});

describe('schemas', () => {
  it.each([['cards', cardsSchema], ['quiz', quizSchema], ['summary', summarySchema], ['terms', termsSchema]])('%s fits what both providers accept', (_, s) => {
    const visit = (n: Record<string, unknown>) => {
      for (const k of Object.keys(n)) expect(['type', 'properties', 'required', 'items', 'enum', 'const', 'anyOf', 'description', 'additionalProperties']).toContain(k);
      if (n.type === 'object') { expect(n.additionalProperties).toBe(false); expect(n.required).toEqual(Object.keys(n.properties as object)); Object.values(n.properties as Record<string, Record<string, unknown>>).forEach(visit); }
      if (n.items) visit(n.items as Record<string, unknown>);
    };
    visit(toStrictJsonSchema(s));
  });
});
