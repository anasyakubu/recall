/** Responses in each provider's documented wire format. Both suites run the same cases against them. */
export interface Recorded { status: number; headers?: Record<string, string>; body: unknown; hang?: boolean }
export interface Wire {
  name: 'openai' | 'anthropic';
  json(text: string): Recorded; refusal(): Recorded; truncated(): Recorded; rateLimited(after: string): Recorded; quota(): Recorded; badKey(): Recorded; badRequest(): Recorded; down(): Recorded;
  stream(parts: string[]): Recorded; streamBreaks(parts: string[]): Recorded; streamRefusal(): Recorded;
}
const J = { 'content-type': 'application/json' };
const sse = (events: { type: string }[]) => events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');

const oaBase = { id: 'resp_01', object: 'response', created_at: 1766000000, model: 'main-model-2026-11', status: 'completed', error: null, incomplete_details: null, parallel_tool_calls: true, tool_choice: 'auto', tools: [], store: false, usage: { input_tokens: 120, input_tokens_details: { cached_tokens: 0 }, output_tokens: 40, output_tokens_details: { reasoning_tokens: 10 }, total_tokens: 160 } };
const oaMsg = (content: object[]) => [{ type: 'reasoning', id: 'rs_1', summary: [] }, { type: 'message', id: 'msg_1', role: 'assistant', status: 'completed', content }];
const oaText = (text: string) => ({ type: 'output_text', text, annotations: [], logprobs: [] });
const oaErr = (status: number, type: string, code: string | null, headers = {}) => ({ status, headers: { ...J, ...headers }, body: { error: { message: 'sk-secret details', type, code, param: null } } });
const oaStream = (parts: string[], tail: object[]) => ({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: sse([
  { type: 'response.created', response: { ...oaBase, status: 'in_progress', output: [], usage: null }, sequence_number: 0 },
  ...parts.map((delta, i) => ({ type: 'response.output_text.delta', item_id: 'msg_1', output_index: 1, content_index: 0, delta, logprobs: [], sequence_number: i + 1 })), ...tail] as { type: string }[]) });
export const openai: Wire = {
  name: 'openai',
  json: (t) => ({ status: 200, headers: J, body: { ...oaBase, output: oaMsg([oaText(t)]) } }),
  refusal: () => ({ status: 200, headers: J, body: { ...oaBase, output: oaMsg([{ type: 'refusal', refusal: 'I cannot help with that.' }]) } }),
  truncated: () => ({ status: 200, headers: J, body: { ...oaBase, status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: oaMsg([oaText('{"cards":[{"fr')]) } }),
  rateLimited: (after) => oaErr(429, 'rate_limit_error', 'rate_limit_exceeded', { 'retry-after': after }),
  quota: () => oaErr(429, 'insufficient_quota', 'insufficient_quota'), badKey: () => oaErr(401, 'invalid_request_error', 'invalid_api_key'), badRequest: () => oaErr(400, 'invalid_request_error', 'invalid_schema'), down: () => oaErr(503, 'server_error', null),
  stream: (p) => oaStream(p, [{ type: 'response.completed', response: { ...oaBase, output: oaMsg([oaText(p.join(''))]) }, sequence_number: 99 }]),
  streamBreaks: (p) => oaStream(p, [{ type: 'error', code: 'server_error', message: 'sk-secret', param: null, sequence_number: 99 }]),
  streamRefusal: () => oaStream([], [{ type: 'response.refusal.delta', item_id: 'msg_1', output_index: 0, content_index: 0, delta: 'I cannot', sequence_number: 1 }]),
};

const anUsage = { input_tokens: 120, output_tokens: 40, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, service_tier: 'standard' };
const anBase = { id: 'msg_01', type: 'message', role: 'assistant', model: 'main-model-2026-11', stop_reason: 'end_turn', stop_sequence: null, stop_details: null, usage: anUsage };
const anErr = (status: number, type: string, headers = {}) => ({ status, headers: { ...J, ...headers }, body: { type: 'error', error: { type, message: 'sk-secret details' }, request_id: 'req_1' } });
const anStream = (parts: string[], tail: object[]) => ({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: sse([
  { type: 'message_start', message: { ...anBase, content: [], stop_reason: null, usage: { ...anUsage, output_tokens: 1 } } },
  { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } }, { type: 'content_block_stop', index: 0 },
  { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } }, { type: 'ping' },
  ...parts.map((text) => ({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text } })), ...tail] as { type: string }[]) });
export const anthropic: Wire = {
  name: 'anthropic',
  json: (t) => ({ status: 200, headers: J, body: { ...anBase, content: [{ type: 'thinking', thinking: '', signature: 'c2ln' }, { type: 'text', text: t }] } }),
  refusal: () => ({ status: 200, headers: J, body: { ...anBase, stop_reason: 'refusal', content: [] } }),
  truncated: () => ({ status: 200, headers: J, body: { ...anBase, stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"cards":[{"fr' }] } }),
  rateLimited: (after) => anErr(429, 'rate_limit_error', { 'retry-after': after }),
  quota: () => anErr(402, 'billing_error'), badKey: () => anErr(401, 'authentication_error'), badRequest: () => anErr(400, 'invalid_request_error'), down: () => anErr(529, 'overloaded_error'),
  stream: (p) => anStream(p, [{ type: 'content_block_stop', index: 1 }, { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 40 } }, { type: 'message_stop' }]),
  streamBreaks: (p) => anStream(p, [{ type: 'error', error: { type: 'overloaded_error', message: 'sk-secret' } }]),
  streamRefusal: () => anStream([], [{ type: 'content_block_stop', index: 1 }, { type: 'message_delta', delta: { stop_reason: 'refusal', stop_sequence: null }, usage: { output_tokens: 3 } }, { type: 'message_stop' }]),
};
