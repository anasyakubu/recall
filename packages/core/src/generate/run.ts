import { clozeNumbers, isDuplicate, normalizeText, quoteSupported, type ArtifactContent, type GenerateInput, type QuizQuestion, type SkippedSection, type SourceRef } from '@recall/shared';
import type { z } from 'zod';
import { AIError, aiErrorMessage } from '../ai/types.js';
import { sha256, stableId } from '../crypto.js';
import { ContinueLater, JobError } from '../errors.js';
import { ArtifactModel, CardModel, DraftModel, JobModel, JobSectionModel, QuizModel, type JobRecord } from '../models.js';
import type { Services } from '../services.js';
import { serverInsert } from '../sync.js';
import { planGeneration, type PlanPassage, type PlanSection } from './plan.js';
import { buildInput, cardsSchema, quizSchema, summarySchema, systemPrompt, termsSchema } from './prompts.js';

type CardItem = z.infer<typeof cardsSchema>['cards'][number];
type QuizItem = z.infer<typeof quizSchema>['questions'][number];
type SummaryItem = z.infer<typeof summarySchema>['sections'][number];
type TermItem = z.infer<typeof termsSchema>['terms'][number];
type JobSectionRow = Awaited<ReturnType<typeof loadSaved>>[number];
const loadSaved = (jobId: string) => JobSectionModel.find({ jobId }).lean();
export interface RunContext { remainingMs(): number; addSpent(tokens: number): void }

const CONCURRENCY = 3;
/** One AI call, its retry and the final writes must fit in what is left of the worker's time. */
const NEEDED_MS = 60_000;

/** Finds the passage a quote really comes from. Items whose quote is nowhere in the section are dropped. */
function supported<T extends { passage: number; quote: string }>(item: T, section: readonly PlanPassage[]): T | null {
  const cited = section.find((p) => p.id === item.passage);
  if (cited && quoteSupported(item.quote, cited.text)) return item;
  const real = section.find((p) => quoteSupported(item.quote, p.text));
  return real ? { ...item, passage: real.id } : null;
}
export function checkCard(c: CardItem, types: readonly string[]): CardItem | null {
  const front = c.front.trim(), back = c.back.trim();
  if (c.type === 'cloze') return types.includes('cloze') && clozeNumbers(front).length ? { ...c, front, back } : null;
  if (!front || !back || clozeNumbers(front).length) return null;
  return types.includes(c.type) ? { ...c, front, back } : types.some((t) => t !== 'cloze') ? { ...c, type: types.find((t) => t !== 'cloze') as CardItem['type'], front, back } : null;
}
export function checkQuestion(q: QuizItem, types: readonly string[]): QuizItem | null {
  if (!types.includes(q.type)) return null;
  const answer = q.answer.trim();
  if (q.type === 'typed') return answer.length <= 120 ? { ...q, answer, options: [] } : null;
  if (q.type === 'boolean') {
    const a = /^true$/i.test(answer) ? 'True' : /^false$/i.test(answer) ? 'False' : null;
    return a ? { ...q, answer: a, options: ['True', 'False'], accepted: [] } : null;
  }
  const options = q.options.map((o) => o.trim());
  const keys = options.map((o) => normalizeText(o) || o);
  if (options.length < 3 || new Set(keys).size !== options.length) return null;
  const match = options.indexOf(answer) >= 0 ? options.indexOf(answer) : keys.indexOf(normalizeText(answer) || answer);
  if (match < 0) return null;
  // Models favour certain positions for the right answer, so the order is set here.
  const order = options.map((o) => [sha256(`${q.prompt}|${o}`), o] as const).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, o]) => o);
  return { ...q, options: order, answer: options[match]!, accepted: [] };
}

async function callSection(s: Services, job: JobRecord, input: GenerateInput, section: PlanSection, existing: string[], half: boolean, ctx: RunContext): Promise<unknown[]> {
  const items = Math.max(1, Math.ceil(section.count * 1.2 * (half ? 0.5 : 1)));
  const task = {
    kind: input.kind, ...(input.kind === 'summary' ? { max_points: Math.max(3, half ? section.count : section.count * 3) } : { items }),
    ...(input.kind === 'cards' ? { cardTypes: input.cardTypes } : {}), ...(input.kind === 'quiz' ? { questionTypes: input.questionTypes } : {}),
    language: input.language, ...(input.focus ? { focus: input.focus } : {}),
  };
  const base = {
    system: systemPrompt(input.kind, input.difficulty), input: buildInput(task, section.passages, existing), tier: 'main' as const, maxOutputTokens: Math.min(32_000, 6000 + items * 500),
  };
  const info = { userId: job.userId, jobId: job._id, task: input.kind };
  const spend = (u: { inputTokens: number; outputTokens: number }) => ctx.addSpent(u.inputTokens + u.outputTokens);
  const keep = <T extends { passage: number; quote: string }>(list: T[]) => list.map((i) => supported(i, section.passages)).filter((i): i is T => i !== null);
  switch (input.kind) {
    case 'cards': return keep((await s.ai.generate(info, { ...base, name: 'flashcards', schema: cardsSchema }, spend)).cards).map((c) => checkCard(c, input.cardTypes)).filter((c) => c !== null);
    case 'quiz': return keep((await s.ai.generate(info, { ...base, name: 'quiz', schema: quizSchema }, spend)).questions).map((q) => checkQuestion(q, input.questionTypes)).filter((q) => q !== null);
    case 'terms': return keep((await s.ai.generate(info, { ...base, name: 'key_terms', schema: termsSchema }, spend)).terms);
    case 'summary': return (await s.ai.generate(info, { ...base, name: 'summary', schema: summarySchema }, spend)).sections.map((x) => ({ ...x, points: keep(x.points) })).filter((x) => x.points.length);
  }
}

async function runSection(s: Services, job: JobRecord, input: GenerateInput, section: PlanSection, existing: string[], ctx: RunContext): Promise<{ items: unknown[]; skipped: string | null }> {
  try {
    for (const half of [false, true]) {
      try {
        const items = await callSection(s, job, input, section, existing, half, ctx);
        if (items.length) return { items, skipped: null };
      } catch (e) {
        if (!(e instanceof AIError) || e.kind !== 'truncated' || half) throw e;
      }
    }
    return { items: [], skipped: 'Recall could not find anything here that it could back up with a quote.' };
  } catch (e) {
    if (e instanceof AIError && !e.temporary && !['auth', 'billing', 'bad_request'].includes(e.kind)) return { items: [], skipped: aiErrorMessage(e.kind) };
    throw e;
  }
}

/** What already exists for these materials or cards, so that "generate more" does not repeat it. */
async function existingItems(userId: string, input: GenerateInput, materialIds: string[], jobId: string): Promise<{ text: string; passage: string | null }[]> {
  const from = { userId, materialIds: { $in: materialIds } };
  const key = (r: SourceRef | null) => (r ? `${r.materialId}:${r.passage}` : null);
  if (input.kind === 'cards') {
    const [cards, drafts] = await Promise.all([
      CardModel.find({ userId, deletedAt: null, 'source.materialId': { $in: materialIds } }, { front: 1, source: 1 }).lean(),
      DraftModel.find({ ...from, deletedAt: null, jobId: { $ne: jobId } }, { front: 1, source: 1 }).lean(),
    ]);
    return [...cards, ...drafts].map((c) => ({ text: c.front, passage: key(c.source) }));
  }
  if (input.kind === 'quiz') {
    const quizzes = await QuizModel.find({ ...(materialIds.length ? from : { userId, deckId: input.deckId }), deletedAt: null, jobId: { $ne: jobId } }, { questions: 1 }).lean();
    return quizzes.flatMap((q) => q.questions.map((x) => ({ text: x.prompt, passage: key(x.source) })));
  }
  if (input.kind === 'terms') {
    const lists = await ArtifactModel.find({ ...from, kind: 'terms', deletedAt: null, jobId: { $ne: jobId } }, { content: 1 }).lean();
    return lists.flatMap((a) => (a.content.kind === 'terms' ? a.content.terms : []).map((t) => ({ text: t.term, passage: key(t.source) })));
  }
  return [];
}

/** Takes each section's share first, then fills any shortfall from what is left over, and keeps reading order. */
export function pickEvenly<T>(sections: { count: number; items: T[] }[], total: number): T[] {
  const taken = sections.map((s) => s.items.slice(0, s.count));
  let n = taken.reduce((a, t) => a + t.length, 0);
  for (let more = true; more && n < total;) {
    more = false;
    sections.forEach((s, i) => { const next = s.items[taken[i]!.length]; if (next !== undefined && n < total) { taken[i]!.push(next); n++; more = true; } });
  }
  return taken.flat().slice(0, total);
}

export async function runGenerate(s: Services, job: JobRecord, ctx: RunContext): Promise<Record<string, unknown>> {
  const input = job.input as unknown as GenerateInput;
  const plan = await planGeneration(s.env, job.userId, input);
  const byId = new Map(plan.passages.map((p) => [p.id, p]));
  const existing = await existingItems(job.userId, input, plan.materialIds, job._id);
  const saved = new Map((await loadSaved(job._id)).map((x) => [x.index, x]));
  const todo = plan.sections.filter((x) => !saved.has(x.index));
  // Sections finish side by side, so a slower write must not move the count back.
  const report = () => JobModel.updateOne({ _id: job._id }, { $max: { 'progress.done': saved.size }, $set: { 'progress.total': plan.sections.length, updatedAt: Date.now() } });
  await report();

  let failure: unknown = null;
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, todo.length) }, async () => {
    for (;;) {
      if (failure) return;
      if (ctx.remainingMs() < s.env.AI_TIMEOUT_MS + NEEDED_MS) { failure ??= new ContinueLater(); return; }
      const section = todo.shift();
      if (!section) return;
      try {
        const here = new Set(section.passages.map((p) => `${p.materialId}:${p.index}`));
        const known = existing.filter((e) => !e.passage || here.has(e.passage)).slice(-80).map((e) => e.text);
        const out = await runSection(s, job, input, section, known, ctx);
        const row = { _id: `${job._id}:${section.index}`, jobId: job._id, userId: job.userId, index: section.index, label: section.label, ...out, expiresAt: job.expiresAt };
        await JobSectionModel.updateOne({ _id: row._id }, { $set: row as object }, { upsert: true });
        saved.set(section.index, row as JobSectionRow);
        await report();
      } catch (e) { failure ??= e; return; }
    }
  }));
  if (failure) throw failure;

  const rows = plan.sections.map((x) => saved.get(x.index)!);
  const skipped: SkippedSection[] = rows.filter((r) => r.skipped).map((r) => ({ label: r.label, reason: r.skipped! }));
  if (skipped.length === rows.length) throw new JobError('nothing_generated', skipped[0]!.reason, true);
  const result = await saveResult(s, job, input, plan.title, plan.materialIds, plan.count, plan.sections, rows.map((r) => r.items), byId, existing.map((e) => e.text), skipped);
  await JobSectionModel.deleteMany({ jobId: job._id });
  return { ...result, skipped };
}

function ref(p: PlanPassage | undefined, quote: string): SourceRef | null {
  if (!p) return null;
  if (!p.materialId) return p.source;
  return { materialId: p.materialId, passage: p.index, label: p.label, quote };
}

async function saveResult(s: Services, job: JobRecord, input: GenerateInput, title: string, materialIds: string[], count: number, sections: PlanSection[], items: unknown[][], byId: Map<number, PlanPassage>, existing: string[], skipped: SkippedSection[]) {
  const { userId } = job, now = Date.now();
  let duplicates = 0;
  const seen = [...existing];
  /** Drops anything too close to what exists or to an earlier section. */
  const unique = <T>(text: (t: T) => string) => sections.map((x, i) => ({ count: x.count, items: (items[i] as T[]).filter((it) => {
    const t = text(it);
    if (seen.some((e) => isDuplicate(e, t))) { duplicates++; return false; }
    seen.push(t); return true;
  }) }));
  const none = () => new JobError('nothing_new', 'Everything Recall found here is already in your cards or quizzes. Choose other pages, or add a focus.', false);

  if (input.kind === 'cards') {
    const cards = pickEvenly(unique<CardItem>((c) => c.front), count);
    if (!cards.length) throw none();
    await serverInsert('draft', userId, cards.map((c, i) => ({ _id: stableId(job._id, i), type: c.type, front: c.front, back: c.back, status: 'pending', deletedAt: null, jobId: job._id, materialIds, source: ref(byId.get(c.passage), c.quote), topic: c.topic, createdAt: now + i })));
    return { draftCount: cards.length, duplicates };
  }
  if (input.kind === 'quiz') {
    const questions: QuizQuestion[] = pickEvenly(unique<QuizItem>((q) => q.prompt), count).map((q, i) => {
      const p = byId.get(q.passage);
      return { id: stableId(job._id, 'q', i), type: q.type, prompt: q.prompt, options: q.options, answer: q.answer, accepted: q.accepted, explanation: q.explanation, topic: q.topic, source: ref(p, q.quote), cardId: p?.cardId ?? null };
    });
    if (!questions.length) throw none();
    const quizId = stableId(job._id, 'quiz');
    await serverInsert('quiz', userId, [{ _id: quizId, title, deletedAt: null, materialIds, deckId: input.deckId, difficulty: input.difficulty, questions, skipped, jobId: job._id, createdAt: now }]);
    return { quizId, duplicates };
  }
  let content: ArtifactContent;
  if (input.kind === 'terms') {
    const terms = pickEvenly(unique<TermItem>((t) => t.term), count);
    if (!terms.length) throw none();
    content = { kind: 'terms', terms: terms.map((t) => ({ term: t.term, definition: t.definition, source: ref(byId.get(t.passage), t.quote) })) };
  } else {
    const out: { heading: string; points: { text: string; source: SourceRef | null }[] }[] = [];
    const said: string[] = [];
    for (const sec of (items as SummaryItem[][]).flat()) {
      const points = sec.points.filter((p) => { const t = normalizeText(p.text); if (said.includes(t)) { duplicates++; return false; } said.push(t); return true; }).map((p) => ({ text: p.text, source: ref(byId.get(p.passage), p.quote) }));
      if (!points.length) continue;
      const same = out.find((o) => normalizeText(o.heading) === normalizeText(sec.heading));
      if (same) same.points.push(...points); else out.push({ heading: sec.heading, points });
    }
    content = { kind: 'summary', sections: out };
  }
  const artifactId = stableId(job._id, 'artifact');
  await serverInsert('artifact', userId, [{ _id: artifactId, title, deletedAt: null, kind: content.kind, materialIds, content, skipped, jobId: job._id, createdAt: now }]);
  return { artifactId, duplicates };
}
