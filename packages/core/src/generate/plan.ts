import { clozeToPlain, estimateTokens, type GenerateEstimate, type GenerateInput, type MaterialScope, type SourceRef } from '@recall/shared';
import type { Env } from '../env.js';
import { AppError, notFound } from '../errors.js';
import { CardModel, DeckModel, MaterialModel, PassageModel } from '../models.js';
import { readUsage } from '../usage.js';

export interface PlanPassage { id: number; label: string; text: string; heading: string; materialId: string | null; index: number; cardId: string | null; source: SourceRef | null }
export interface PlanSection { index: number; label: string; passages: PlanPassage[]; count: number }
export interface Plan { title: string; materialIds: string[]; passages: PlanPassage[]; sections: PlanSection[]; count: number; tokens: number }

/** Loads the chosen pages, checking that every material belongs to this user and is ready to use. */
export async function loadPassages(userId: string, scopes: readonly MaterialScope[]): Promise<{ title: string; passages: PlanPassage[] }> {
  const ids = [...new Set(scopes.map((s) => s.materialId))];
  const materials = new Map((await MaterialModel.find({ _id: { $in: ids }, userId, deletedAt: null }).lean()).map((m) => [m._id, m]));
  const passages: PlanPassage[] = [];
  for (const id of ids) {
    const m = materials.get(id);
    if (!m) throw notFound('material');
    if (m.status !== 'ready') throw new AppError(409, 'not_ready', `"${m.title}" is still being read. Wait until it is ready.`);
    if (!m.ocrReviewed) throw new AppError(409, 'needs_review', `Check the recognized text in "${m.title}" first.`);
    const mine = scopes.filter((s) => s.materialId === id);
    const ranges = mine.some((s) => !s.ranges.length) ? [] : mine.flatMap((s) => s.ranges);
    const filter = ranges.length ? { $or: ranges.map((r) => ({ index: { $gte: r.from, $lte: r.to } })) } : {};
    for (const p of await PassageModel.find({ userId, materialId: id, ...filter }).sort({ index: 1 }).lean()) {
      if (!p.text.trim()) continue;
      passages.push({ id: passages.length + 1, label: ids.length > 1 ? `${m.title}, ${p.label}` : p.label, heading: p.heading, text: p.text, materialId: id, index: p.index, cardId: null, source: null });
    }
  }
  if (!passages.length) throw new AppError(422, 'no_text', 'There is no text in the pages you chose. Choose other pages.');
  const first = materials.get(ids[0]!)!.title;
  return { title: ids.length > 1 ? `${first} and ${ids.length - 1} more` : first, passages };
}

async function loadCards(userId: string, input: GenerateInput): Promise<{ title: string; passages: PlanPassage[] }> {
  const deck = input.deckId ? await DeckModel.findOne({ _id: input.deckId, userId, deletedAt: null }).lean() : null;
  if (input.deckId && !deck) throw notFound('deck');
  const cards = await CardModel.find({ userId, deletedAt: null, ...(input.cardIds.length ? { _id: { $in: input.cardIds } } : { deckId: input.deckId!, suspended: false }) }).sort({ createdAt: 1 }).limit(1000).lean();
  if (input.cardIds.length && cards.length < new Set(input.cardIds).size) throw notFound('card');
  const passages = cards.map((c, i) => ({ id: i + 1, label: `Card ${i + 1}`, heading: '', text: [clozeToPlain(c.front), c.back].filter((t) => t.trim()).join('\n'), materialId: null, index: i, cardId: c._id, source: c.source })).filter((p) => p.text.trim());
  if (passages.length < 2) throw new AppError(422, 'too_few_cards', 'Add at least two cards with text before making a quiz.');
  return { title: deck?.title ?? 'Selected cards', passages };
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
function autoCount(kind: GenerateInput['kind'], chars: number, passages: number): number {
  switch (kind) {
    case 'cards': return clamp(Math.round(Math.max(chars / 450, passages)), 5, 150);
    case 'quiz': return clamp(Math.round(chars / 900), 5, 30);
    case 'terms': return clamp(Math.round(chars / 900), 5, 80);
    case 'summary': return passages;
  }
}
const OUTPUT_TOKENS = { cards: 140, quiz: 260, terms: 110, summary: 90 };
export const PROMPT_TOKENS = 900;

/** Cuts the text into sections and shares the items out, so that every part of a long file is covered. */
export function planSections(passages: PlanPassage[], kind: GenerateInput['kind'], wanted: number | null, maxChars: number): { sections: PlanSection[]; count: number; tokens: number } {
  const chars = passages.reduce((n, p) => n + p.text.length, 0);
  const count = wanted ?? autoCount(kind, chars, passages.length);
  let groups: PlanPassage[][] = [];
  let size = Infinity;
  for (const p of passages) {
    if (size + p.text.length > maxChars) { groups.push([]); size = 0; }
    groups.at(-1)!.push(p); size += p.text.length;
  }
  if (kind !== 'summary' && groups.length > count) {
    const merged: PlanPassage[][] = Array.from({ length: count }, () => []);
    groups.forEach((g, i) => merged[Math.floor((i * count) / groups.length)]!.push(...g));
    groups = merged;
  }
  // Largest remainder: at least one item each, the rest by length.
  const sizes = groups.map((g) => g.reduce((n, p) => n + p.text.length, 0));
  const spare = Math.max(0, count - groups.length);
  const exact = sizes.map((s) => (s / Math.max(1, chars)) * spare);
  const counts = exact.map((e) => 1 + Math.floor(e));
  let left = Math.max(0, count - counts.reduce((a, b) => a + b, 0));
  for (const i of exact.map((e, i) => [e % 1, i] as const).sort((a, b) => b[0] - a[0]).map(([, i]) => i)) { if (left-- <= 0) break; counts[i]!++; }
  const sections = groups.map((g, i) => ({ index: i, passages: g, count: kind === 'summary' ? g.length : counts[i]!, label: g.length > 1 ? `${g[0]!.label} to ${g.at(-1)!.label}` : g[0]!.label }));
  const items = kind === 'summary' ? Math.ceil(chars / 500) : Math.ceil(count * 1.2);
  return { sections, count, tokens: estimateTokens(chars) + sections.length * PROMPT_TOKENS + items * OUTPUT_TOKENS[kind] };
}

export async function planGeneration(env: Env, userId: string, input: GenerateInput): Promise<Plan> {
  const { title, passages } = input.materials.length ? await loadPassages(userId, input.materials) : await loadCards(userId, input);
  return { title, passages, materialIds: [...new Set(passages.flatMap((p) => p.materialId ?? p.source?.materialId ?? []))], ...planSections(passages, input.kind, input.count, env.AI_SECTION_CHARS) };
}
export async function estimateGeneration(env: Env, userId: string, input: GenerateInput): Promise<GenerateEstimate> {
  const plan = await planGeneration(env, userId, input);
  const { ai } = await readUsage(env, userId);
  const left = Math.max(0, ai.limit - ai.used);
  return { sections: plan.sections.length, tokens: plan.tokens, shareOfRemaining: left ? plan.tokens / left : Infinity, allowed: plan.tokens <= left };
}
