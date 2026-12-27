import type { UsageView } from '@recall/shared';
import type { Env } from './env.js';
import { AppError } from './errors.js';
import { UsageModel } from './models.js';

export const usageDay = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);
const LIMIT = { ai: 'AI_DAILY_TOKENS', pages: 'OCR_DAILY_PAGES' } as const;
const expiry = () => new Date(Date.now() + 40 * 86_400_000);

export async function readUsage(env: Env, userId: string): Promise<UsageView> {
  const day = usageDay();
  const u = await UsageModel.findById(`${userId}:${day}`).lean();
  return { ai: { used: Math.max(0, u?.ai ?? 0), limit: env.AI_DAILY_TOKENS }, pages: { used: Math.max(0, u?.pages ?? 0), limit: env.OCR_DAILY_PAGES }, resetsAt: Date.parse(`${day}T00:00:00Z`) + 86_400_000 };
}

/** Takes `amount` from today's allowance in one atomic step, or throws. */
export async function reserveUsage(env: Env, userId: string, kind: 'ai' | 'pages', amount: number): Promise<string> {
  const day = usageDay();
  const limit = env[LIMIT[kind]];
  const over = () => new AppError(429, kind === 'ai' ? 'ai_limit' : 'page_limit', kind === 'ai'
    ? 'This needs more than what is left of your AI allowance today. Choose a smaller range, or try again tomorrow.'
    : 'This file has more scanned pages than you have left today. Try again tomorrow, or upload fewer pages.');
  if (amount > limit) throw over();
  const _id = `${userId}:${day}`;
  await UsageModel.updateOne({ _id }, { $setOnInsert: { userId, ai: 0, pages: 0, expiresAt: expiry() } }, { upsert: true }).catch((e: { code?: number }) => { if (e.code !== 11000) throw e; });
  const got = await UsageModel.updateOne({ _id, [kind]: { $lte: limit - amount } }, { $inc: { [kind]: amount } });
  if (!got.matchedCount) throw over();
  return day;
}
export async function adjustUsage(userId: string, day: string, kind: 'ai' | 'pages', delta: number) {
  if (delta) await UsageModel.updateOne({ _id: `${userId}:${day}` }, { $inc: { [kind]: delta } });
}
