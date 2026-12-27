import { z } from 'zod';
import { cardTypeSchema, idSchema, questionTypeSchema, reviewLogSchema, timezoneSchema, type Artifact, type Attempt, type Card, type Course, type Deck, type Draft, type Material, type Quiz, type ReviewLog, type SettingsDoc } from './entities.js';

export interface ApiErrorBody { error: { code: string; message: string; fields?: Record<string, string> } }

/* ---------- Auth ---------- */
export const emailSchema = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address').max(254));
export const passwordSchema = z.string().min(10, 'Use at least 10 characters').max(200, 'Use at most 200 characters');
export const signUpSchema = z.object({ email: emailSchema, password: passwordSchema, timezone: timezoneSchema.default('UTC') });
export const signInSchema = z.object({ email: emailSchema, password: z.string().min(1, 'Enter your password').max(200) });
export const tokenSchema = z.object({ token: z.string().min(20).max(500) });
export const forgotSchema = z.object({ email: emailSchema });
export const resetSchema = z.object({ token: z.string().min(20).max(500), password: passwordSchema });
export const changePasswordSchema = z.object({ current: z.string().min(1, 'Enter your current password').max(200), password: passwordSchema });
export const deleteAccountSchema = z.object({ password: z.string().min(1, 'Enter your password').max(200) });

export interface SessionUser { id: string; email: string; createdAt: number; emailDeliverable: boolean }
export interface SessionResponse { accessToken: string; expiresAt: number; user: SessionUser }

/* ---------- Sync ---------- */
export const syncOpSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('patch'), opId: idSchema,
    entity: z.enum(['settings', 'course', 'deck', 'card', 'material', 'draft', 'artifact', 'quiz', 'attempt']),
    id: idSchema, patch: z.record(z.string(), z.unknown()), clock: z.record(z.string(), z.number().int().nonnegative()),
  }),
  z.object({ type: z.literal('log'), opId: idSchema, log: reviewLogSchema }),
]);
export type SyncOp = z.infer<typeof syncOpSchema>;
export const MAX_PUSH_OPS = 200;
export const pushSchema = z.object({ ops: z.array(syncOpSchema).min(1).max(MAX_PUSH_OPS) });
export interface PushResponse { applied: string[]; rejected: { opId: string; code: string; message: string }[]; serverTime: number }

export interface PullChanges {
  settings: SettingsDoc[]; course: Course[]; deck: Deck[]; card: Card[]; log: (ReviewLog & { seq?: number })[];
  material: Material[]; draft: Draft[]; artifact: Artifact[]; quiz: Quiz[]; attempt: Attempt[];
}
export interface PullResponse { changes: PullChanges; cursor: number; hasMore: boolean; serverTime: number }

/* ---------- Materials ---------- */
export const createMaterialSchema = z.object({
  fileName: z.string().trim().min(1).max(255), size: z.number().int().positive(), mime: z.string().max(200).default(''), courseId: idSchema.nullable().default(null),
});
export const pasteMaterialSchema = z.object({ title: z.string().trim().min(1, 'Add a title').max(200), text: z.string().trim().min(20, 'Paste at least a few sentences').max(500_000), courseId: idSchema.nullable().default(null) });
export interface UploadTarget { url: string; fields: Record<string, string>; expiresAt: number }
export interface UploadLimits { maxFileMb: number; maxPages: number; aiProviders: string[] }
export const editPassageSchema = z.object({ text: z.string().max(50_000) });
export const deleteMaterialSchema = z.object({ generated: z.enum(['keep', 'delete']) });

/* ---------- Generation ---------- */
export const difficultySchema = z.enum(['easy', 'medium', 'hard', 'mixed']);
export type Difficulty = z.infer<typeof difficultySchema>;
export const materialScopeSchema = z.object({
  materialId: idSchema,
  /** Inclusive passage index ranges. Empty means the whole file. */
  ranges: z.array(z.object({ from: z.number().int().min(0), to: z.number().int().min(0) }).refine((r) => r.to >= r.from, 'The end must come after the start')).max(50).default([]),
});
export type MaterialScope = z.infer<typeof materialScopeSchema>;
export const generateSchema = z.object({
  kind: z.enum(['cards', 'quiz', 'summary', 'terms']),
  materials: z.array(materialScopeSchema).max(20).default([]),
  deckId: idSchema.nullable().default(null),
  cardIds: z.array(idSchema).max(500).default([]),
  /** null lets Recall decide */
  count: z.number().int().min(1).max(200).nullable().default(null),
  difficulty: difficultySchema.default('mixed'),
  cardTypes: z.array(cardTypeSchema).min(1).default(['basic', 'cloze']),
  questionTypes: z.array(questionTypeSchema).min(1).default(['choice', 'boolean', 'typed']),
  focus: z.string().trim().max(500).default(''),
  language: z.string().max(40).default('Same as the material'),
}).refine((g) => g.materials.length > 0 || (g.kind === 'quiz' && (g.deckId !== null || g.cardIds.length > 0)), { message: 'Choose something to generate from', path: ['materials'] });
export type GenerateInput = z.infer<typeof generateSchema>;
export type GenerateRequest = z.input<typeof generateSchema>;

export interface GenerateEstimate { sections: number; tokens: number; shareOfRemaining: number; allowed: boolean }

export const askSchema = z.object({ question: z.string().trim().min(3, 'Ask a full question').max(1000), materials: z.array(materialScopeSchema).min(1).max(20) });
export type AskEvent =
  | { type: 'text'; text: string }
  | { type: 'done'; artifactId: string }
  | { type: 'error'; code: string; message: string };

export type JobStatus = 'queued' | 'running' | 'done' | 'failed';
export interface JobView {
  id: string; type: string; kind: string | null; status: JobStatus; progress: { done: number; total: number };
  error: { code: string; message: string; retryable: boolean } | null;
  result: { quizId?: string; artifactId?: string; draftCount?: number; skipped?: { label: string; reason: string }[]; duplicates?: number } | null;
  materialIds: string[]; createdAt: number;
}

export interface UsageView { ai: { used: number; limit: number }; pages: { used: number; limit: number }; resetsAt: number }

/* ---------- Media ---------- */
export const createMediaSchema = z.object({ id: idSchema, mime: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/gif']), size: z.number().int().positive() });
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

/* ---------- Push ---------- */
export const pushSubscriptionSchema = z.object({
  endpoint: z.url({ protocol: /^https$/ }).max(2000),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
});
