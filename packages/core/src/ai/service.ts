import type { Env } from '../env.js';
import type { Logger } from '../logger.js';
import { AiCallModel } from '../models.js';
import { AnthropicProvider } from './anthropic.js';
import { MockProvider } from './mock.js';
import { OpenAIProvider } from './openai.js';
import { AIError, type AIProvider, type GenerateRequest, type ProviderName, type StreamRequest, type Tier, type TokenUsage } from './types.js';

export interface CallInfo { userId: string; jobId?: string | null; task: string }
export type Prices = Partial<Record<ProviderName, Record<Tier, { input: number; output: number }>>>;
export interface CallRecord extends CallInfo { provider: ProviderName; model: string; usage: TokenUsage; latencyMs: number; costUsd: number; outcome: string }

export interface AIServiceOptions {
  primary: AIProvider; fallback?: AIProvider | null; prices?: Prices; models?: Partial<Record<ProviderName, Record<Tier, string>>>;
  record?: (c: CallRecord) => Promise<void>; log?: Logger;
  attempts?: number; baseDelayMs?: number; maxDelayMs?: number; sleep?: (ms: number) => Promise<void>; random?: () => number;
}

/** Retries, fallback and cost records, the same for every provider. */
export class AIService {
  private o: Required<Pick<AIServiceOptions, 'attempts' | 'baseDelayMs' | 'maxDelayMs' | 'sleep' | 'random'>> & AIServiceOptions;
  constructor(o: AIServiceOptions) {
    this.o = { attempts: 3, baseDelayMs: 1000, maxDelayMs: 30_000, sleep: (ms) => new Promise((r) => setTimeout(r, ms)), random: Math.random, ...o };
  }
  get providers() { return [this.o.primary, ...(this.o.fallback ? [this.o.fallback] : [])]; }

  private async record(p: AIProvider, info: CallInfo, tier: Tier, started: number, usage: TokenUsage, outcome: string, model?: string) {
    const price = this.o.prices?.[p.name]?.[tier] ?? { input: 0, output: 0 };
    const costUsd = (usage.inputTokens * price.input + usage.outputTokens * price.output) / 1e6;
    try { await this.o.record?.({ ...info, provider: p.name, model: model ?? this.o.models?.[p.name]?.[tier] ?? p.name, usage, latencyMs: Date.now() - started, costUsd, outcome }); }
    catch (err) { this.o.log?.warn({ err }, 'could not record AI usage'); }
  }

  /** How long to wait before the next try, or null when waiting is pointless. */
  private delay(e: AIError, attempt: number): number | null {
    if (!e.temporary || attempt >= this.o.attempts) return null;
    if (e.retryAfterMs !== null) return e.retryAfterMs > this.o.maxDelayMs ? null : e.retryAfterMs + this.o.random() * 250;
    return this.o.random() * Math.min(this.o.maxDelayMs, this.o.baseDelayMs * 2 ** attempt);
  }

  /** `onUsage` hears about every attempt that cost tokens, including failed ones. */
  async generate<T>(info: CallInfo, request: GenerateRequest<T>, onUsage?: (u: TokenUsage) => void): Promise<T> {
    let last: AIError | null = null;
    for (const p of this.providers) {
      let invalidRetried = false;
      for (let attempt = 1; ; attempt++) {
        const started = Date.now();
        try {
          const r = await p.generate(request);
          onUsage?.(r.usage);
          await this.record(p, info, request.tier, started, r.usage, 'ok', r.model);
          return r.data;
        } catch (err) {
          const e = err instanceof AIError ? err : new AIError('unavailable', p.name, err instanceof Error ? err.name : 'unknown');
          if (e.usage) onUsage?.(e.usage);
          await this.record(p, info, request.tier, started, e.usage ?? { inputTokens: 0, outputTokens: 0 }, e.kind);
          last = e;
          if (e.kind === 'invalid_output' && !invalidRetried) { invalidRetried = true; continue; }
          const wait = this.delay(e, attempt);
          if (wait !== null) { await this.o.sleep(wait); continue; }
          if (!e.temporary) { this.o.log?.warn({ provider: p.name, kind: e.kind, detail: e.message, task: info.task }, 'AI call failed'); throw e; }
          break;
        }
      }
      this.o.log?.warn({ provider: p.name, kind: last?.kind, task: info.task }, 'AI provider gave up after retries');
    }
    throw last!;
  }

  /** Retries and falls back only before the first word is out. After that the answer stays with one provider. */
  async *stream(info: CallInfo, request: StreamRequest, onUsage?: (u: TokenUsage) => void): AsyncGenerator<string> {
    let last: AIError | null = null;
    for (const p of this.providers) {
      for (let attempt = 1; ; attempt++) {
        const started = Date.now();
        let spoke = false, chars = 0;
        try {
          for await (const part of p.stream(request)) {
            if (part.type === 'text') { spoke = true; chars += part.text.length; yield part.text; }
            else { onUsage?.(part.usage); await this.record(p, info, request.tier, started, part.usage, 'ok', part.model); return; }
          }
          throw new AIError('unavailable', p.name, 'stream ended early');
        } catch (err) {
          const e = err instanceof AIError ? err : new AIError('unavailable', p.name, err instanceof Error ? err.name : 'unknown');
          // A stopped stream still cost something, so charge a fair estimate.
          const usage = e.usage ?? (spoke ? { inputTokens: Math.ceil((request.system.length + request.input.length) / 3.6), outputTokens: Math.ceil(chars / 3.6) } : { inputTokens: 0, outputTokens: 0 });
          if (usage.inputTokens) onUsage?.(usage);
          await this.record(p, info, request.tier, started, usage, e.kind);
          last = e;
          if (spoke) throw e;
          const wait = this.delay(e, attempt);
          if (wait !== null) { await this.o.sleep(wait); continue; }
          if (!e.temporary) throw e;
          break;
        }
      }
    }
    throw last!;
  }
}

export function createAI(env: Env, log?: Logger, o: { fetch?: typeof fetch } = {}): AIService {
  const make = (name: ProviderName): AIProvider => {
    if (name === 'mock') return new MockProvider();
    const p = name === 'openai'
      ? { apiKey: env.OPENAI_API_KEY!, models: { main: env.OPENAI_MAIN_MODEL!, fast: env.OPENAI_FAST_MODEL! }, effort: env.OPENAI_EFFORT }
      : { apiKey: env.ANTHROPIC_API_KEY!, models: { main: env.ANTHROPIC_MAIN_MODEL!, fast: env.ANTHROPIC_FAST_MODEL! }, effort: env.ANTHROPIC_EFFORT };
    return new (name === 'openai' ? OpenAIProvider : AnthropicProvider)({ ...p, timeoutMs: env.AI_TIMEOUT_MS, fetch: o.fetch });
  };
  return new AIService({
    primary: make(env.AI_PROVIDER), fallback: env.AI_FALLBACK_PROVIDER ? make(env.AI_FALLBACK_PROVIDER) : null, log,
    prices: { openai: { main: env.OPENAI_MAIN_PRICE, fast: env.OPENAI_FAST_PRICE }, anthropic: { main: env.ANTHROPIC_MAIN_PRICE, fast: env.ANTHROPIC_FAST_PRICE } },
    models: { openai: { main: env.OPENAI_MAIN_MODEL ?? '', fast: env.OPENAI_FAST_MODEL ?? '' }, anthropic: { main: env.ANTHROPIC_MAIN_MODEL ?? '', fast: env.ANTHROPIC_FAST_MODEL ?? '' } },
    record: async (c) => {
      await AiCallModel.create({ userId: c.userId, jobId: c.jobId ?? null, task: c.task, provider: c.provider, model: c.model, inputTokens: c.usage.inputTokens, outputTokens: c.usage.outputTokens, latencyMs: c.latencyMs, costUsd: c.costUsd, outcome: c.outcome, createdAt: new Date() });
    },
  });
}

const DISPLAY: Record<ProviderName, string> = { openai: 'OpenAI', anthropic: 'Anthropic', mock: 'a local test model' };
export const providerNames = (env: Env) => [env.AI_PROVIDER, env.AI_FALLBACK_PROVIDER].filter((p): p is ProviderName => Boolean(p)).map((p) => DISPLAY[p]);
