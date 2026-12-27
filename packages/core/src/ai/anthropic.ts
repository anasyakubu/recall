import Anthropic from '@anthropic-ai/sdk';
import type { ProviderOptions } from './openai.js';
import { toStrictJsonSchema } from './schema.js';
import { AIError, parseRetryAfter, type AIProvider, type GenerateRequest, type GenerateResult, type StreamPart, type StreamRequest, type Tier, type TokenUsage } from './types.js';

type Effort = NonNullable<Anthropic.OutputConfig['effort']>;

export class AnthropicProvider implements AIProvider {
  readonly name = 'anthropic' as const;
  private client: Anthropic;
  constructor(private o: ProviderOptions) {
    this.client = new Anthropic({ apiKey: o.apiKey, maxRetries: 0, timeout: o.timeoutMs, ...(o.fetch ? { fetch: o.fetch } : {}) });
  }

  private params(r: { system: string; input: string; tier: Tier; maxOutputTokens: number }) {
    return { model: this.o.models[r.tier], max_tokens: r.maxOutputTokens, system: r.system, messages: [{ role: 'user' as const, content: r.input }] };
  }
  private effort() { return this.o.effort ? { effort: this.o.effort as Effort } : {}; }

  async generate<T>(r: GenerateRequest<T>): Promise<GenerateResult<T>> {
    let res: Anthropic.Message;
    try {
      res = await this.client.messages.create(
        { ...this.params(r), output_config: { ...this.effort(), format: { type: 'json_schema', schema: toStrictJsonSchema(r.schema) } } },
        { signal: r.signal },
      );
    } catch (e) { throw this.wrap(e); }
    const usage = this.usage(res.usage);
    this.check(res.stop_reason, usage);
    const last = res.content.findLast((b) => b.type === 'text');
    let json: unknown;
    try { json = JSON.parse(last?.text ?? ''); } catch { throw new AIError('invalid_output', this.name, 'not JSON', { usage }); }
    const parsed = r.schema.safeParse(json);
    if (!parsed.success) throw new AIError('invalid_output', this.name, parsed.error.issues[0]?.path.join('.') ?? 'schema', { usage });
    return { data: parsed.data, usage, model: res.model };
  }

  async *stream(r: StreamRequest): AsyncIterable<StreamPart> {
    try {
      const stream = this.client.messages.stream({ ...this.params(r), ...(this.o.effort ? { output_config: this.effort() } : {}) }, { signal: r.signal });
      for await (const e of stream) {
        if (e.type === 'content_block_delta' && e.delta.type === 'text_delta') yield { type: 'text', text: e.delta.text };
      }
      const final = await stream.finalMessage();
      const usage = this.usage(final.usage);
      this.check(final.stop_reason, usage);
      yield { type: 'end', usage, model: final.model };
    } catch (e) { throw this.wrap(e); }
  }

  private usage(u: Anthropic.Usage): TokenUsage {
    return { inputTokens: u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0), outputTokens: u.output_tokens };
  }
  private check(reason: string | null, usage: TokenUsage) {
    if (reason === 'end_turn' || reason === 'stop_sequence') return;
    if (reason === 'refusal') throw new AIError('refusal', this.name, 'refusal', { usage });
    if (reason === 'max_tokens' || reason === 'model_context_window_exceeded') throw new AIError('truncated', this.name, reason, { usage });
    throw new AIError('invalid_output', this.name, reason ?? 'no stop reason', { usage });
  }
  private wrap(e: unknown): AIError {
    if (e instanceof AIError) return e;
    if (e instanceof Anthropic.APIUserAbortError) return new AIError('aborted', this.name, 'aborted');
    if (e instanceof Anthropic.APIConnectionTimeoutError) return new AIError('timeout', this.name, 'timeout');
    if (e instanceof Anthropic.APIConnectionError) return new AIError('unavailable', this.name, 'connection');
    if (e instanceof Anthropic.RateLimitError) return new AIError('rate_limited', this.name, '429', { retryAfterMs: parseRetryAfter(e.headers) });
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return new AIError('auth', this.name, String(e.status));
    if (e instanceof Anthropic.APIError) {
      const type = (e.error as { error?: { type?: string } } | undefined)?.error?.type;
      if (e.status === 402 || type === 'billing_error') return new AIError('billing', this.name, 'billing');
      if (e.status === 408 || e.status === 504) return new AIError('timeout', this.name, String(e.status));
      // Errors inside a stream arrive without a status.
      if (e.status === undefined) return new AIError(type === 'rate_limit_error' ? 'rate_limited' : type === 'invalid_request_error' ? 'bad_request' : 'unavailable', this.name, type ?? 'stream');
      if (e.status >= 500 || e.status === 409) return new AIError('unavailable', this.name, String(e.status), { retryAfterMs: parseRetryAfter(e.headers) });
      return new AIError('bad_request', this.name, `${e.status} ${type ?? ''}`.trim());
    }
    return new AIError('unavailable', this.name, e instanceof Error ? e.name : 'unknown');
  }
}
