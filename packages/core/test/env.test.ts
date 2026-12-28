import { describe, expect, it } from 'vitest';
import { loadEnv } from '../src/env.js';
import { baseEnv } from './helpers.js';

const dev = { ...baseEnv, MONGODB_URI: 'mongodb://x' };
const prod = { ...dev, NODE_ENV: 'production', WEB_ORIGIN: 'https://recall.example', STORAGE_DRIVER: 's3', S3_BUCKET: 'b', MAIL_DRIVER: 'ses', MAIL_FROM: 'a@b.co', QUEUE_DRIVER: 'sqs', JOBS_QUEUE_URL: 'https://q', OCR_DRIVER: 'textract', PUSH_DRIVER: 'off', AI_PROVIDER: 'openai', OPENAI_API_KEY: 'k', OPENAI_MAIN_MODEL: 'm', OPENAI_FAST_MODEL: 'f' };

describe('environment', () => {
  it('starts locally with no AWS account and no AI keys', () => { expect(loadEnv(dev).AI_PROVIDER).toBe('mock'); });
  it('accepts a complete production setup', () => { expect(loadEnv(prod).production).toBe(true); });
  it.each([['STORAGE_DRIVER'], ['MAIL_DRIVER'], ['QUEUE_DRIVER'], ['OCR_DRIVER'], ['PUSH_DRIVER']])('refuses %s=local in production', (k) => {
    expect(() => loadEnv({ ...prod, [k]: 'local' })).toThrow(new RegExp(`${k}=local`));
  });
  it('refuses the mock AI in production, as main or fallback', () => {
    expect(() => loadEnv({ ...prod, AI_PROVIDER: 'mock' })).toThrow(/mock/);
    expect(() => loadEnv({ ...prod, AI_FALLBACK_PROVIDER: 'mock' })).toThrow(/mock/);
  });
  it('treats Vercel and Lambda as production even if NODE_ENV is missing', () => {
    expect(() => loadEnv({ ...dev, NODE_ENV: '', VERCEL: '1' })).toThrow(/development only/);
    expect(() => loadEnv({ ...dev, NODE_ENV: '', AWS_LAMBDA_FUNCTION_NAME: 'x' })).toThrow(/development only/);
  });
  it('asks only for the keys of the providers in use', () => {
    const { OPENAI_API_KEY: _k, ...noKey } = prod;
    expect(() => loadEnv(noKey)).toThrow(/OPENAI_API_KEY/);
    const anthropic = { ...noKey, AI_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'k', ANTHROPIC_MAIN_MODEL: 'm', ANTHROPIC_FAST_MODEL: 'f' };
    expect(loadEnv(anthropic).AI_PROVIDER).toBe('anthropic');
    expect(() => loadEnv({ ...anthropic, AI_FALLBACK_PROVIDER: 'openai' })).toThrow(/OPENAI_API_KEY/);
  });
  it('takes the database name from MONGODB_DB, then from the address, then uses recall', () => {
    const name = (MONGODB_URI: string, MONGODB_DB = '') => loadEnv({ ...dev, MONGODB_URI, MONGODB_DB }).MONGODB_DB;
    expect(name('mongodb://x/other', 'mine')).toBe('mine');
    expect(name('mongodb+srv://u:p%2Fw@a.example,b.example/other?w=majority')).toBe('other');
    for (const uri of ['mongodb://x', 'mongodb://x/', 'mongodb+srv://u:p@x/?w=majority', 'mongodb://x?w=majority']) expect(name(uri)).toBe('recall');
    expect(() => name('mongodb://x', 'a/b')).toThrow(/MONGODB_DB/);
  });
  it('never prints the value of a bad setting', () => {
    try { loadEnv({ ...dev, ACCESS_TOKEN_SECRET: 'short-secret' }); expect.unreachable(); } catch (e) { expect(String(e)).not.toContain('short-secret'); }
  });
});
