import { describe, expect, it } from 'vitest';
import { createAI } from '../src/ai/service.js';
import { loadEnv } from '../src/env.js';
import { buildInput, cardsSchema, systemPrompt } from '../src/generate/prompts.js';
import { baseEnv } from './helpers.js';

/** Calls the real APIs and costs a few cents. Runs only through `pnpm test:live-ai`, for each provider that has a key. */
describe.runIf(process.env.RUN_LIVE_AI === '1').each(['openai', 'anthropic'] as const)('live: %s', (name) => {
  const key = process.env[`${name.toUpperCase()}_API_KEY`];
  it.runIf(Boolean(key))('makes a cited card and streams an answer', async () => {
    const ai = createAI(loadEnv({ ...baseEnv, MONGODB_URI: 'mongodb://unused', ...process.env, NODE_ENV: 'test', AI_PROVIDER: name, AI_FALLBACK_PROVIDER: '' }));
    (ai as unknown as { o: { record: undefined } }).o.record = undefined;
    const text = 'Osmosis is the net movement of water through a partially permeable membrane.';
    const out = await ai.generate({ userId: 'live', task: 'cards' }, { name: 'flashcards', schema: cardsSchema, system: systemPrompt('cards', 'easy'), input: buildInput({ kind: 'cards', items: 1, cardTypes: ['basic'], language: 'English' }, [{ id: 1, label: 'Page 1', text }], []), tier: 'main', maxOutputTokens: 4000 });
    expect(out.cards[0]!.passage).toBe(1);
    let said = '';
    for await (const t of ai.stream({ userId: 'live', task: 'ask' }, { system: 'Answer in one word.', input: 'What colour is a clear daytime sky?', tier: 'fast', maxOutputTokens: 1000 })) said += t;
    expect(said.toLowerCase()).toContain('blue');
  }, 120_000);
});
