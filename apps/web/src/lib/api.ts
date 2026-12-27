import type { ApiErrorBody, SessionResponse } from '@recall/shared';
import { endSession, rememberUser, useSession } from './session';

export class ApiError extends Error {
  constructor(readonly code: string, message: string, readonly status = 0, readonly fields: Record<string, string> = {}) { super(message); }
}
export const isOffline = (e: unknown) => e instanceof ApiError && e.code === 'offline';
export const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Try again.');

/** Kept in memory only. A reload gets a new one through the refresh cookie. */
let token: { value: string; expiresAt: number } | null = null;
export const forgetToken = () => { token = null; };

async function send(path: string, init: RequestInit): Promise<Response> {
  try { return await fetch(`/api${path}`, { ...init, credentials: 'same-origin' }); }
  catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new ApiError('offline', navigator.onLine ? 'Recall could not reach the server. Try again in a moment.' : 'You are offline.');
  }
}
async function toError(r: Response): Promise<ApiError> {
  const body = (await r.json().catch(() => null)) as ApiErrorBody | null;
  if (body?.error?.code) return new ApiError(body.error.code, body.error.message, r.status, body.error.fields);
  return new ApiError('unavailable', 'Recall is not responding. Try again in a moment.', r.status);
}

export function startSession(s: SessionResponse) { token = { value: s.accessToken, expiresAt: s.expiresAt }; rememberUser(s.user); }

/** Auth routes use the cookie, so they carry a header that another site cannot send. */
export async function authPost<T>(path: string, body: object = {}, withToken = false): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-Recall-Request': '1' };
  if (withToken) headers.Authorization = `Bearer ${await accessToken()}`;
  const r = await send(`/auth/${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  if (!r.ok) throw await toError(r);
  return (r.status === 204 ? undefined : await r.json()) as T;
}

let refreshing: Promise<void> | null = null;
export function refresh(): Promise<void> {
  refreshing ??= (async () => {
    try { startSession(await authPost<SessionResponse>('refresh')); }
    catch (e) { if (e instanceof ApiError && e.status === 401) { token = null; endSession(); } throw e; }
  })().finally(() => { refreshing = null; });
  return refreshing;
}
async function accessToken(): Promise<string> {
  if (!token || token.expiresAt < Date.now() + 20_000) await refresh();
  return token!.value;
}

interface Options { method?: string; body?: unknown; signal?: AbortSignal | undefined }
export async function call(path: string, o: Options = {}): Promise<Response> {
  const go = async () => send(path, { method: o.method ?? (o.body === undefined ? 'GET' : 'POST'), headers: { Authorization: `Bearer ${await accessToken()}`, ...(o.body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(o.body === undefined ? {} : { body: JSON.stringify(o.body) }), ...(o.signal ? { signal: o.signal } : {}) });
  let r = await go();
  if (r.status === 401 && useSession.getState().user) { token = null; r = await go(); }
  if (!r.ok) throw await toError(r);
  return r;
}
export async function api<T>(path: string, o: Options = {}): Promise<T> {
  const r = await call(path, o);
  return (r.status === 204 ? undefined : await r.json()) as T;
}
