import type { z } from 'zod';

export type Tier = 'main' | 'fast';
export type ProviderName = 'openai' | 'anthropic' | 'mock';
export interface TokenUsage { inputTokens: number; outputTokens: number }

export interface GenerateRequest<T> {
  /** Short snake_case name, sent to the provider with the schema. */
  name: string;
  schema: z.ZodType<T>;
  system: string;
  input: string;
  tier: Tier;
  maxOutputTokens: number;
  signal?: AbortSignal;
}
export interface GenerateResult<T> { data: T; usage: TokenUsage; model: string }
export interface StreamRequest { system: string; input: string; tier: Tier; maxOutputTokens: number; signal?: AbortSignal }
export type StreamPart = { type: 'text'; text: string } | { type: 'end'; usage: TokenUsage; model: string };

/** Everything the app needs from a language model. Only the classes implementing it may import a provider SDK. */
export interface AIProvider {
  readonly name: ProviderName;
  generate<T>(request: GenerateRequest<T>): Promise<GenerateResult<T>>;
  stream(request: StreamRequest): AsyncIterable<StreamPart>;
}

export type AIErrorKind =
  | 'rate_limited' | 'timeout' | 'unavailable'          // temporary
  | 'refusal' | 'truncated' | 'invalid_output' | 'bad_request' | 'auth' | 'billing' | 'aborted';
const TEMPORARY: readonly AIErrorKind[] = ['rate_limited', 'timeout', 'unavailable'];

export class AIError extends Error {
  override name = 'AIError';
  readonly retryAfterMs: number | null;
  readonly usage: TokenUsage | null;
  constructor(readonly kind: AIErrorKind, readonly provider: ProviderName, detail: string, o: { retryAfterMs?: number | null; usage?: TokenUsage | null } = {}) {
    super(`${provider}: ${kind} (${detail})`);
    this.retryAfterMs = o.retryAfterMs ?? null;
    this.usage = o.usage ?? null;
  }
  get temporary() { return TEMPORARY.includes(this.kind); }
}

export function parseRetryAfter(headers: { get(name: string): string | null } | undefined, now = Date.now()): number | null {
  const ms = Number(headers?.get('retry-after-ms'));
  if (ms > 0) return ms;
  const raw = headers?.get('retry-after');
  if (!raw) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(raw);
  return Number.isNaN(date) ? null : Math.max(0, date - now);
}

/** What the learner reads. Never includes provider details. */
export function aiErrorMessage(kind: AIErrorKind): string {
  switch (kind) {
    case 'rate_limited': case 'unavailable': return 'The AI service is busy. Try again in a few minutes.';
    case 'timeout': return 'The AI service took too long to answer. Try again, or choose a smaller range.';
    case 'refusal': return 'The AI service declined to work with this text.';
    case 'truncated': return 'The answer was too long to finish. Choose a smaller range or fewer items.';
    case 'invalid_output': return 'The AI service returned something Recall could not use. Try again.';
    case 'aborted': return 'Stopped.';
    default: return 'AI features are unavailable because of a setup problem. We have logged it.';
  }
}
