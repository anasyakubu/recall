import OpenAI from 'openai';
import { toStrictJsonSchema } from './schema.js';
import { AIError, parseRetryAfter, type AIProvider, type GenerateRequest, type GenerateResult, type StreamPart, type StreamRequest, type Tier, type TokenUsage } from './types.js';

export interface ProviderOptions { apiKey: string; models: Record<Tier, string>; effort?: string; timeoutMs: number; fetch?: typeof fetch }
type Response = OpenAI.Responses.Response;

export class OpenAIProvider implements AIProvider {
  readonly name = 'openai' as const;
  private client: OpenAI;
  constructor(private o: ProviderOptions) {
    this.client = new OpenAI({ apiKey: o.apiKey, maxRetries: 0, timeout: o.timeoutMs, ...(o.fetch ? { fetch: o.fetch } : {}) });
  }

  private params(r: { system: string; input: string; tier: Tier; maxOutputTokens: number }) {
    return {
      model: this.o.models[r.tier], instructions: r.system, input: r.input, max_output_tokens: r.maxOutputTokens, store: false,
      ...(this.o.effort ? { reasoning: { effort: this.o.effort as OpenAI.ReasoningEffort } } : {}),
    };
  }

  async generate<T>(r: GenerateRequest<T>): Promise<GenerateResult<T>> {
    let res: Response;
    try {
      res = await this.client.responses.create(
        { ...this.params(r), text: { format: { type: 'json_schema', name: r.name, strict: true, schema: toStrictJsonSchema(r.schema) } } },
        { signal: r.signal },
      );
    } catch (e) { throw this.wrap(e); }
    const usage = this.usage(res);
    this.check(res, usage);
    let json: unknown;
    try { json = JSON.parse(this.text(res)); } catch { throw new AIError('invalid_output', this.name, 'not JSON', { usage }); }
    const parsed = r.schema.safeParse(json);
    if (!parsed.success) throw new AIError('invalid_output', this.name, parsed.error.issues[0]?.path.join('.') ?? 'schema', { usage });
    return { data: parsed.data, usage, model: res.model };
  }

  async *stream(r: StreamRequest): AsyncIterable<StreamPart> {
    try {
      const events = await this.client.responses.create({ ...this.params(r), stream: true }, { signal: r.signal });
      let ended = false;
      for await (const e of events) {
        if (e.type === 'response.output_text.delta') yield { type: 'text', text: e.delta };
        else if (e.type === 'response.refusal.delta') throw new AIError('refusal', this.name, 'refusal');
        else if (e.type === 'error') throw new AIError('unavailable', this.name, e.code ?? 'stream error');
        else if (e.type === 'response.completed' || e.type === 'response.incomplete' || e.type === 'response.failed') {
          const usage = this.usage(e.response);
          this.check(e.response, usage);
          ended = true;
          yield { type: 'end', usage, model: e.response.model };
        }
      }
      if (!ended) throw new AIError('unavailable', this.name, 'stream ended early');
    } catch (e) { throw this.wrap(e); }
  }

  private usage(res: Response): TokenUsage { return { inputTokens: res.usage?.input_tokens ?? 0, outputTokens: res.usage?.output_tokens ?? 0 }; }
  private text(res: Response) {
    return res.output.flatMap((i) => (i.type === 'message' ? i.content : [])).map((c) => (c.type === 'output_text' ? c.text : '')).join('');
  }
  private check(res: Response, usage: TokenUsage) {
    if (res.output.some((i) => i.type === 'message' && i.content.some((c) => c.type === 'refusal'))) throw new AIError('refusal', this.name, 'refusal', { usage });
    if (res.status === 'incomplete') {
      const reason = res.incomplete_details?.reason;
      throw new AIError(reason === 'content_filter' ? 'refusal' : 'truncated', this.name, reason ?? 'incomplete', { usage });
    }
    if (res.status === 'failed') {
      const code = res.error?.code ?? 'failed';
      throw new AIError(code === 'rate_limit_exceeded' ? 'rate_limited' : code === 'server_error' ? 'unavailable' : 'bad_request', this.name, code, { usage });
    }
  }
  private wrap(e: unknown): AIError {
    if (e instanceof AIError) return e;
    if (e instanceof OpenAI.APIUserAbortError) return new AIError('aborted', this.name, 'aborted');
    if (e instanceof OpenAI.APIConnectionTimeoutError) return new AIError('timeout', this.name, 'timeout');
    if (e instanceof OpenAI.APIConnectionError) return new AIError('unavailable', this.name, 'connection');
    if (e instanceof OpenAI.RateLimitError) {
      if (e.code === 'insufficient_quota' || e.type === 'insufficient_quota') return new AIError('billing', this.name, 'insufficient_quota');
      return new AIError('rate_limited', this.name, '429', { retryAfterMs: parseRetryAfter(e.headers) });
    }
    if (e instanceof OpenAI.AuthenticationError || e instanceof OpenAI.PermissionDeniedError) return new AIError('auth', this.name, String(e.status));
    if (e instanceof OpenAI.APIError) {
      if (e.status === 408) return new AIError('timeout', this.name, '408');
      if (e.status === undefined || e.status >= 500 || e.status === 409) return new AIError('unavailable', this.name, String(e.status ?? 'stream'), { retryAfterMs: parseRetryAfter(e.headers) });
      return new AIError('bad_request', this.name, `${e.status} ${e.code ?? ''}`.trim());
    }
    return new AIError('unavailable', this.name, e instanceof Error ? e.name : 'unknown');
  }
}
