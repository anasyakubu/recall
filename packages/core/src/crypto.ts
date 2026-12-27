import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { argon2id, argon2Verify } from 'hash-wasm';

export const uuid = () => randomUUID();
export const sha256 = (v: string | Uint8Array) => createHash('sha256').update(v).digest('hex');
export const randomToken = () => randomBytes(32).toString('base64url');

/** The same inputs always give the same UUID, so a repeated job overwrites its own output. */
export function stableId(...parts: (string | number)[]): string {
  const h = createHash('sha256').update(parts.join('\u0000')).digest();
  h[6] = (h[6]! & 0x0f) | 0x50;
  h[8] = (h[8]! & 0x3f) | 0x80;
  const s = h.subarray(0, 16).toString('hex');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

const ARGON = { parallelism: 1, iterations: 2, memorySize: 19_456, hashLength: 32 } as const;
export const hashPassword = (password: string) => argon2id({ password, salt: randomBytes(16), ...ARGON, outputType: 'encoded' });
export const verifyPassword = (password: string, hash: string) => argon2Verify({ password, hash });

/** Signed payloads for links: `payload.signature`, bound to one purpose. */
export function signPayload(secret: string, purpose: string, payload: object): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${createHmac('sha256', secret).update(`${purpose}.${body}`).digest('base64url')}`;
}
export function readPayload<T>(secret: string, purpose: string, token: string): T | null {
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const want = createHmac('sha256', secret).update(`${purpose}.${body}`).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try { return JSON.parse(Buffer.from(body, 'base64url').toString()) as T; } catch { return null; }
}
