import { AppError, AIError, aiErrorMessage, type Services, sha256 } from '@recall/core';
import { RateLimitModel } from '@recall/core';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { z } from 'zod';

// eslint-disable-next-line @typescript-eslint/no-namespace -- the only way to extend Express's own request type
declare global { namespace Express { interface Request { id: string; userId: string } } }

export function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  const fields: Record<string, string> = {};
  for (const i of r.error.issues) fields[i.path.join('.') || 'form'] ??= i.message;
  throw new AppError(422, 'invalid', Object.values(fields)[0] ?? 'Check the highlighted fields.', fields);
}
export const idParam = (req: Request, name = 'id') => {
  const r = z.uuid().safeParse(req.params[name]);
  if (!r.success) throw new AppError(404, 'not_found', 'That item does not exist.');
  return r.data;
};

/** Counts in MongoDB, because function instances share no memory. Keys are hashed, so no address is stored. */
export async function hit(name: string, who: string, limit: number, windowMs: number) {
  const slot = Math.floor(Date.now() / windowMs), _id = `${name}:${sha256(who).slice(0, 32)}:${slot}`;
  const bump = () => RateLimitModel.findOneAndUpdate({ _id }, { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((slot + 2) * windowMs) } }, { upsert: true, returnDocument: 'after' }).lean();
  const r = await bump().catch((e: { code?: number }) => { if (e.code === 11000) return bump(); throw e; });
  if ((r?.count ?? 0) > limit) {
    const e = new AppError(429, 'rate_limited', 'Too many attempts. Wait a few minutes and try again.');
    throw Object.assign(e, { retryAfter: Math.ceil(((slot + 1) * windowMs - Date.now()) / 1000) });
  }
}
export const MINUTE = 60_000, HOUR = 60 * MINUTE;
export const limitUser = (name: string, limit: number, windowMs = HOUR): RequestHandler => async (req, _res, next) => { await hit(name, req.userId, limit, windowMs); next(); };
export const limitIp = (name: string, limit: number, windowMs = 15 * MINUTE): RequestHandler => async (req, _res, next) => { await hit(name, req.ip ?? 'unknown', limit, windowMs); next(); };

/** Cookies are only accepted together with an allowed origin and a header that a cross-site form cannot set. */
export const csrf = (s: Services): RequestHandler => {
  const allowed = new Set([s.env.WEB_ORIGIN, ...s.env.ALLOWED_ORIGINS]);
  return (req, _res, next) => {
    if (!allowed.has(req.get('origin') ?? '') || req.get('x-recall-request') !== '1') throw new AppError(403, 'forbidden_origin', 'This request did not come from Recall.');
    next();
  };
};

export const errorHandler = (s: Services) => (err: unknown, req: Request, res: Response, _next: NextFunction) => {
  if (res.headersSent) { res.destroy(); return; }
  const http = err as { type?: string; status?: number };
  let e: AppError;
  if (err instanceof AppError) e = err;
  else if (err instanceof AIError) e = new AppError(503, `ai_${err.kind}`, aiErrorMessage(err.kind));
  else if (http.type === 'entity.too.large') e = new AppError(413, 'too_large', 'That is too much to send at once.');
  else if (http.type === 'entity.parse.failed' || http.status === 400) e = new AppError(400, 'bad_request', 'The request could not be read.');
  else {
    s.log.error({ err, requestId: req.id }, 'request failed');
    const db = /^Mongo(ServerSelection|Network|oseServerSelection)|MongooseServerSelection/.test((err as Error)?.name ?? '');
    e = db ? new AppError(503, 'unavailable', 'Recall is having trouble right now. Try again in a minute.') : new AppError(500, 'internal', 'Something went wrong on our side. Try again.');
  }
  const after = (e as AppError & { retryAfter?: number }).retryAfter;
  if (after) res.setHeader('Retry-After', String(after));
  res.status(e.status).json({ error: { code: e.code, message: e.message, ...(e.fields ? { fields: e.fields } : {}) } });
};
