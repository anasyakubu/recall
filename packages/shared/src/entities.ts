import { z } from 'zod';
import { BLOCK_COLORS } from './constants.js';

export const idSchema = z.uuid();
export const colorSchema = z.enum(BLOCK_COLORS);
const ms = z.number().int().nonnegative();
const nullableMs = ms.nullable();
const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 18:30');

export const timezoneSchema = z.string().max(64).refine((tz) => {
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; }
}, 'Unknown time zone');

/* ---------- Settings ---------- */
export const reminderSettingsSchema = z.object({
  enabled: z.boolean(),
  channels: z.array(z.enum(['email', 'push'])).max(2),
  /** 0 is Sunday */
  days: z.array(z.number().int().min(0).max(6)).max(7),
  time: timeOfDay,
  quietStart: timeOfDay,
  quietEnd: timeOfDay,
});
export type ReminderSettings = z.infer<typeof reminderSettingsSchema>;

export const settingsFields = {
  name: z.string().trim().max(80),
  studying: z.string().trim().max(120),
  dailyGoal: z.number().int().min(1).max(1000),
  timezone: timezoneSchema,
  dayRollover: z.number().int().min(0).max(12),
  retention: z.number().min(0.7).max(0.97),
  newPerDay: z.number().int().min(0).max(500),
  maxReviews: z.number().int().min(1).max(5000),
  reminders: reminderSettingsSchema,
  theme: z.enum(['system', 'light', 'dark']),
  onboardedAt: nullableMs,
};
export const settingsSchema = z.object(settingsFields);
export type Settings = z.infer<typeof settingsSchema>;

export const DEFAULT_SETTINGS: Settings = {
  name: '', studying: '', dailyGoal: 20, timezone: 'UTC', dayRollover: 4, retention: 0.9, newPerDay: 20, maxReviews: 200,
  reminders: { enabled: false, channels: ['email'], days: [0, 1, 2, 3, 4, 5, 6], time: '18:00', quietStart: '22:00', quietEnd: '07:00' },
  theme: 'system', onboardedAt: null,
};

/* ---------- Content ---------- */
export const sourceRefSchema = z.object({
  materialId: idSchema,
  passage: z.number().int().nonnegative(),
  label: z.string().max(200),
  quote: z.string().max(1000),
});
export type SourceRef = z.infer<typeof sourceRefSchema>;

export const courseFields = { name: z.string().trim().min(1).max(120), color: colorSchema, createdAt: ms, deletedAt: nullableMs };

export const deckFields = {
  title: z.string().trim().min(1).max(160),
  description: z.string().max(2000),
  color: colorSchema,
  tags: z.array(z.string().trim().min(1).max(40)).max(30),
  courseId: idSchema.nullable(),
  archivedAt: nullableMs,
  createdAt: ms,
  deletedAt: nullableMs,
};

export const cardTypeSchema = z.enum(['basic', 'reversed', 'cloze']);
export type CardType = z.infer<typeof cardTypeSchema>;

export const cardFields = {
  deckId: idSchema,
  type: cardTypeSchema,
  front: z.string().max(10_000),
  back: z.string().max(10_000),
  frontImageId: idSchema.nullable(),
  backImageId: idSchema.nullable(),
  tags: z.array(z.string().trim().min(1).max(40)).max(30),
  suspended: z.boolean(),
  source: sourceRefSchema.nullable(),
  createdAt: ms,
  deletedAt: nullableMs,
};

export const unitSchema = z.object({
  ord: z.number().int(),
  due: ms,
  stability: z.number(),
  difficulty: z.number(),
  reps: z.number().int(),
  lapses: z.number().int(),
  /** 0 new, 1 learning, 2 review, 3 relearning */
  state: z.number().int().min(0).max(3),
  step: z.number().int(),
  scheduledDays: z.number(),
  lastReview: nullableMs,
});
export type Unit = z.infer<typeof unitSchema>;

/* ---------- Review logs ---------- */
const logBase = { id: idSchema, cardId: idSchema, ord: z.number().int().min(0).max(500), reviewedAt: ms, deviceId: z.string().max(64) };
export const ratingLogSchema = z.object({
  ...logBase, kind: z.literal('rating'),
  rating: z.number().int().min(1).max(4),
  durationMs: z.number().int().min(0).max(3_600_000),
  retention: z.number().min(0.7).max(0.97),
});
export const undoLogSchema = z.object({ ...logBase, kind: z.literal('undo'), targetId: idSchema });
export const reviewLogSchema = z.discriminatedUnion('kind', [ratingLogSchema, undoLogSchema]);
export type RatingLog = z.infer<typeof ratingLogSchema>;
export type UndoLog = z.infer<typeof undoLogSchema>;
export type ReviewLog = z.infer<typeof reviewLogSchema>;

/* ---------- Materials ---------- */
export const materialKindSchema = z.enum(['pdf', 'pptx', 'docx', 'text', 'image']);
export type MaterialKind = z.infer<typeof materialKindSchema>;
export const materialStatusSchema = z.enum(['uploading', 'queued', 'reading', 'ready', 'failed']);
export type MaterialStatus = z.infer<typeof materialStatusSchema>;
export const materialFields = { title: z.string().trim().min(1).max(200), courseId: idSchema.nullable() };

export interface MaterialTopic { title: string; from: number; to: number }
export interface MaterialError { code: string; message: string; retryable: boolean }
export interface MaterialServerFields {
  fileName: string; kind: MaterialKind | null; size: number; status: MaterialStatus;
  progress: { done: number; total: number } | null; error: MaterialError | null;
  /** page, slide or section */
  unitName: 'page' | 'slide' | 'section' | 'photo'; passageCount: number; charCount: number;
  ocrPassages: number; ocrReviewed: boolean; emptyPassages: number; topics: MaterialTopic[]; createdAt: number; deletedAt: number | null;
}

export interface Passage {
  index: number;
  label: string;
  heading: string;
  text: string;
  source: 'text' | 'ocr';
  edited: boolean;
}

/* ---------- Generated content ---------- */
export const draftFields = {
  type: cardTypeSchema, front: cardFields.front, back: cardFields.back,
  status: z.enum(['pending', 'accepted', 'rejected']), deletedAt: nullableMs,
};
export interface DraftServerFields { jobId: string; materialIds: string[]; source: SourceRef | null; topic: string; createdAt: number }

export interface SummaryContent { kind: 'summary'; sections: { heading: string; points: { text: string; source: SourceRef | null }[] }[] }
export interface TermsContent { kind: 'terms'; terms: { term: string; definition: string; source: SourceRef | null }[] }
export interface AskContent { kind: 'ask'; question: string; answer: string; found: boolean; citations: SourceRef[] }
export type ArtifactContent = SummaryContent | TermsContent | AskContent;
export const artifactFields = { title: z.string().trim().min(1).max(200), deletedAt: nullableMs };
export interface ArtifactServerFields { kind: ArtifactContent['kind']; materialIds: string[]; content: ArtifactContent; skipped: SkippedSection[]; jobId: string | null; createdAt: number }
export interface SkippedSection { label: string; reason: string }

export const questionTypeSchema = z.enum(['choice', 'boolean', 'typed']);
export type QuestionType = z.infer<typeof questionTypeSchema>;
export interface QuizQuestion {
  id: string; type: QuestionType; prompt: string; options: string[]; answer: string; accepted: string[];
  explanation: string; topic: string; source: SourceRef | null; cardId: string | null;
}
export const quizFields = { title: z.string().trim().min(1).max(200), deletedAt: nullableMs };
export interface QuizServerFields {
  materialIds: string[]; deckId: string | null; difficulty: string; questions: QuizQuestion[]; skipped: SkippedSection[]; jobId: string | null; createdAt: number;
}

export const attemptFields = {
  quizId: idSchema,
  answers: z.record(z.string(), z.object({ value: z.string().max(500), correct: z.boolean(), overridden: z.boolean() })),
  position: z.number().int().min(0),
  timeLimitMs: nullableMs,
  elapsedMs: ms,
  startedAt: ms,
  completedAt: nullableMs,
  score: z.number().int().min(0).nullable(),
  total: z.number().int().min(0),
  deletedAt: nullableMs,
};

/* ---------- Synced documents ---------- */
export type Clock = Record<string, number>;
export interface Synced { id: string; clock: Clock; seq?: number }
export type Fields<T extends z.ZodRawShape> = z.infer<z.ZodObject<T>>;

export type Course = Synced & Fields<typeof courseFields>;
export type Deck = Synced & Fields<typeof deckFields>;
export type Card = Synced & Fields<typeof cardFields> & { units: Unit[] };
export type Material = Synced & Fields<typeof materialFields> & MaterialServerFields;
export type Draft = Synced & Fields<typeof draftFields> & DraftServerFields;
export type Artifact = Synced & Fields<typeof artifactFields> & ArtifactServerFields;
export type Quiz = Synced & Fields<typeof quizFields> & QuizServerFields;
export type Attempt = Synced & Fields<typeof attemptFields>;
export type SettingsDoc = Synced & Settings;

/** Fields a client may write, per entity. Everything else belongs to the server. */
export const ENTITY_FIELDS = {
  settings: settingsFields, course: courseFields, deck: deckFields, card: cardFields, material: materialFields,
  draft: draftFields, artifact: artifactFields, quiz: quizFields, attempt: attemptFields,
} as const;
export type EntityName = keyof typeof ENTITY_FIELDS;
/** Entities a client may create. The rest only ever start on the server. */
export const CLIENT_CREATABLE: readonly EntityName[] = ['course', 'deck', 'card', 'attempt'];

export const ENTITY_DEFAULTS = {
  course: () => ({ name: 'Untitled', color: 'lilac', createdAt: 0, deletedAt: null }),
  deck: () => ({ title: 'Untitled', description: '', color: 'lilac', tags: [], courseId: null, archivedAt: null, createdAt: 0, deletedAt: null }),
  card: () => ({ deckId: '', type: 'basic', front: '', back: '', frontImageId: null, backImageId: null, tags: [], suspended: false, source: null, createdAt: 0, deletedAt: null }),
  attempt: () => ({ quizId: '', answers: {}, position: 0, timeLimitMs: null, elapsedMs: 0, startedAt: 0, completedAt: null, score: null, total: 0, deletedAt: null }),
} as const;
