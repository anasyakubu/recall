import type { ArtifactServerFields, Card, Clock, Course, Deck, Draft, Artifact, Attempt, EntityName, JobStatus, Material, Passage, Quiz, ReviewLog, Settings } from '@recall/shared';
import mongoose, { Schema, type Model } from 'mongoose';

const { Mixed } = Schema.Types;
const opts = { versionKey: false, minimize: false, id: false } as const;
function model<T>(name: string, schema: Schema): Model<T> {
  return (mongoose.models[name] ?? mongoose.model(name, schema)) as unknown as Model<T>;
}
const str = { type: String, default: '' }, num = { type: Number, default: 0 }, nnum = { type: Number, default: null }, nstr = { type: String, default: null };

/* ---------- Synced ---------- */
export type Stored<T extends { id: string }> = Omit<T, 'id' | 'seq'> & { _id: string; userId: string; seq: number };
function synced<T extends { id: string }>(name: string, fields: Record<string, unknown>, index?: (s: Schema) => void) {
  const s = new Schema({ _id: String, userId: { type: String, required: true }, seq: { type: Number, required: true }, clock: { type: Mixed, default: () => ({}) }, ...fields }, opts);
  s.index({ userId: 1, seq: 1 });
  index?.(s);
  return model<Stored<T>>(name, s);
}

export interface SettingsRecord extends Settings { id: string; clock: Clock; reminderAt: number | null }
export const SettingsModel = synced<SettingsRecord>('Settings', {
  name: str, studying: str, dailyGoal: num, timezone: str, dayRollover: num, retention: num, newPerDay: num, maxReviews: num, reminders: Mixed, theme: str, onboardedAt: nnum,
  reminderAt: nnum,
}, (s) => s.index({ reminderAt: 1 }, { partialFilterExpression: { reminderAt: { $type: 'number' } } }));
export const CourseModel = synced<Course>('Course', { name: str, color: str, createdAt: num, deletedAt: nnum });
export const DeckModel = synced<Deck>('Deck', { title: str, description: str, color: str, tags: [String], courseId: nstr, archivedAt: nnum, createdAt: num, deletedAt: nnum });
export const CardModel = synced<Card>('Card', {
  deckId: str, type: str, front: str, back: str, frontImageId: nstr, backImageId: nstr, tags: [String], suspended: { type: Boolean, default: false }, source: { type: Mixed, default: null }, createdAt: num, deletedAt: nnum,
  units: [new Schema({ ord: Number, due: Number, stability: Number, difficulty: Number, reps: Number, lapses: Number, state: Number, step: Number, scheduledDays: Number, lastReview: Number }, { _id: false })],
}, (s) => { s.index({ userId: 1, deckId: 1 }); s.index({ userId: 1, 'units.due': 1 }); s.index({ userId: 1, 'source.materialId': 1 }); });
export const MaterialModel = synced<Material & { key: string | null; mime: string; sha256: string | null }>('Material', {
  title: str, courseId: nstr, fileName: str, kind: nstr, size: num, status: str, progress: { type: Mixed, default: null }, error: { type: Mixed, default: null }, unitName: str, passageCount: num, charCount: num,
  ocrPassages: num, ocrReviewed: { type: Boolean, default: false }, emptyPassages: num, topics: { type: Mixed, default: () => [] }, createdAt: num, deletedAt: nnum, key: nstr, mime: str, sha256: nstr,
});
export const DraftModel = synced<Draft>('Draft', { type: str, front: str, back: str, status: str, deletedAt: nnum, jobId: str, materialIds: [String], source: { type: Mixed, default: null }, topic: str, createdAt: num }, (s) => s.index({ userId: 1, materialIds: 1 }));
export const ArtifactModel = synced<Artifact>('Artifact', { title: str, deletedAt: nnum, kind: str, materialIds: [String], content: Mixed, skipped: { type: Mixed, default: () => [] }, jobId: nstr, createdAt: num } satisfies Record<keyof ArtifactServerFields | 'title' | 'deletedAt', unknown>, (s) => s.index({ userId: 1, materialIds: 1 }));
export const QuizModel = synced<Quiz>('Quiz', { title: str, deletedAt: nnum, materialIds: [String], deckId: nstr, difficulty: str, questions: { type: Mixed, default: () => [] }, skipped: { type: Mixed, default: () => [] }, jobId: nstr, createdAt: num }, (s) => s.index({ userId: 1, materialIds: 1 }));
export const AttemptModel = synced<Attempt>('Attempt', { quizId: str, answers: { type: Mixed, default: () => ({}) }, position: num, timeLimitMs: nnum, elapsedMs: num, startedAt: num, completedAt: nnum, score: nnum, total: num, deletedAt: nnum });

export type StoredLog = Omit<ReviewLog, 'id'> & { _id: string; userId: string; seq: number };
const logSchema = new Schema({ _id: String, userId: { type: String, required: true }, seq: { type: Number, required: true }, kind: String, cardId: String, ord: Number, rating: Number, reviewedAt: Number, durationMs: Number, retention: Number, deviceId: String, targetId: String }, opts);
logSchema.index({ userId: 1, seq: 1 });
logSchema.index({ userId: 1, reviewedAt: 1 });
logSchema.index({ userId: 1, cardId: 1 });
export const ReviewLogModel = model<StoredLog>('ReviewLog', logSchema);

export const ENTITY_MODELS: Record<EntityName, Model<Stored<{ id: string; clock: Clock } & Record<string, unknown>>>> = {
  settings: SettingsModel, course: CourseModel, deck: DeckModel, card: CardModel, material: MaterialModel, draft: DraftModel, artifact: ArtifactModel, quiz: QuizModel, attempt: AttemptModel,
} as never;

/** One per user: hands out sequence numbers and guards writes. */
export interface SyncState { _id: string; alloc: number; committed: number; lockedBy: string | null; lockedUntil: number }
export const SyncStateModel = model<SyncState>('SyncState', new Schema({ _id: String, alloc: num, committed: num, lockedBy: nstr, lockedUntil: num }, opts));

/* ---------- Accounts ---------- */
export interface UserRecord { _id: string; email: string; passwordHash: string; verifiedAt: number | null; createdAt: number; emailStatus: 'ok' | 'bounced' | 'complained'; deletingAt: number | null }
export const UserModel = model<UserRecord>('User', new Schema({ _id: String, email: { type: String, unique: true }, passwordHash: String, verifiedAt: nnum, createdAt: Number, emailStatus: { type: String, default: 'ok' }, deletingAt: nnum }, opts));

export interface SessionRecord { _id: string; userId: string; family: string; tokenHash: string; replacedAt: number | null; revokedAt: number | null; createdAt: number; expiresAt: Date }
const sessionSchema = new Schema({ _id: String, userId: { type: String, index: true }, family: { type: String, index: true }, tokenHash: { type: String, unique: true }, replacedAt: nnum, revokedAt: nnum, createdAt: Number, expiresAt: Date }, opts);
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const SessionModel = model<SessionRecord>('Session', sessionSchema);

export interface EmailTokenRecord { _id: string; userId: string; purpose: 'verify' | 'reset'; passwordHash: string | null; expiresAt: Date }
const emailTokenSchema = new Schema({ _id: String, userId: { type: String, index: true }, purpose: String, passwordHash: nstr, expiresAt: Date }, opts);
emailTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const EmailTokenModel = model<EmailTokenRecord>('EmailToken', emailTokenSchema);

export interface RateLimitRecord { _id: string; count: number; expiresAt: Date }
const rateSchema = new Schema({ _id: String, count: Number, expiresAt: Date }, opts);
rateSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const RateLimitModel = model<RateLimitRecord>('RateLimit', rateSchema);

/* ---------- Materials ---------- */
export interface PassageRecord extends Passage { userId: string; materialId: string }
const passageSchema = new Schema({ userId: String, materialId: String, index: Number, label: str, heading: str, text: str, source: str, edited: { type: Boolean, default: false } }, opts);
passageSchema.index({ materialId: 1, index: 1 }, { unique: true });
passageSchema.index({ userId: 1, materialId: 1, index: 1 });
export const PassageModel = model<PassageRecord>('Passage', passageSchema);

export interface MediaRecord { _id: string; userId: string; key: string; mime: string; size: number; status: 'uploading' | 'ready'; createdAt: number }
const mediaSchema = new Schema({ _id: String, userId: { type: String, index: true }, key: String, mime: String, size: Number, status: String, createdAt: Number }, opts);
export const MediaModel = model<MediaRecord>('Media', mediaSchema);

/* ---------- Jobs ---------- */
export type JobType = 'extract' | 'generate' | 'delete-account';
export interface JobRecord {
  _id: string; userId: string; type: JobType; status: JobStatus; input: Record<string, unknown>; materialIds: string[];
  progress: { done: number; total: number }; error: { code: string; message: string; retryable: boolean } | null; result: Record<string, unknown> | null;
  attempts: number; lockedUntil: number; reservation: { day: string; tokens: number } | null; spent: number; createdAt: number; updatedAt: number; expiresAt: Date;
}
const jobSchema = new Schema({
  _id: String, userId: String, type: String, status: String, input: Mixed, materialIds: [String], progress: Mixed, error: { type: Mixed, default: null }, result: { type: Mixed, default: null },
  attempts: num, lockedUntil: num, reservation: { type: Mixed, default: null }, spent: num, createdAt: Number, updatedAt: Number, expiresAt: Date,
}, opts);
jobSchema.index({ userId: 1, status: 1, createdAt: -1 });
jobSchema.index({ status: 1, updatedAt: 1 });
jobSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const JobModel = model<JobRecord>('Job', jobSchema);

/** One finished section of a long generation job, kept so that a retry does not pay for it twice. */
export interface JobSectionRecord { _id: string; jobId: string; userId: string; index: number; label: string; items: unknown[]; skipped: string | null; expiresAt: Date }
const jobSectionSchema = new Schema({ _id: String, jobId: { type: String, index: true }, userId: { type: String, index: true }, index: Number, label: String, items: { type: Mixed, default: () => [] }, skipped: nstr, expiresAt: Date }, opts);
jobSectionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const JobSectionModel = model<JobSectionRecord>('JobSection', jobSectionSchema);

/* ---------- AI usage ---------- */
export interface UsageRecord { _id: string; userId: string; ai: number; pages: number; expiresAt: Date }
const usageSchema = new Schema({ _id: String, userId: { type: String, index: true }, ai: num, pages: num, expiresAt: Date }, opts);
usageSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const UsageModel = model<UsageRecord>('Usage', usageSchema);

export interface AiCallRecord { userId: string; jobId: string | null; task: string; provider: string; model: string; inputTokens: number; outputTokens: number; latencyMs: number; costUsd: number; outcome: string; createdAt: Date }
const aiCallSchema = new Schema({ userId: { type: String, index: true }, jobId: nstr, task: String, provider: String, model: String, inputTokens: Number, outputTokens: Number, latencyMs: Number, costUsd: Number, outcome: String, createdAt: Date }, opts);
aiCallSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 86_400 });
export const AiCallModel = model<AiCallRecord>('AiCall', aiCallSchema);

/* ---------- Reminders ---------- */
export interface ReminderSendRecord { _id: string; userId: string; date: string; channel: 'email' | 'push'; status: 'sending' | 'sent' | 'skipped'; expiresAt: Date }
const reminderSendSchema = new Schema({ _id: String, userId: String, date: String, channel: String, status: String, expiresAt: Date }, opts);
reminderSendSchema.index({ userId: 1, date: 1, channel: 1 }, { unique: true });
reminderSendSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const ReminderSendModel = model<ReminderSendRecord>('ReminderSend', reminderSendSchema);

export interface PushSubscriptionRecord { _id: string; userId: string; endpoint: string; keys: { p256dh: string; auth: string }; createdAt: number }
export const PushSubscriptionModel = model<PushSubscriptionRecord>('PushSubscription', new Schema({ _id: String, userId: { type: String, index: true }, endpoint: String, keys: Mixed, createdAt: Number }, opts));

/** Every collection that holds a user's data, for export, deletion and isolation tests. */
export const USER_COLLECTIONS = [
  SettingsModel, CourseModel, DeckModel, CardModel, ReviewLogModel, MaterialModel, DraftModel, ArtifactModel, QuizModel, AttemptModel, PassageModel, MediaModel, JobModel, JobSectionModel, UsageModel, AiCallModel, ReminderSendModel, PushSubscriptionModel, SessionModel, EmailTokenModel,
] as unknown as Model<{ userId: string }>[];

export async function ensureIndexes() { await Promise.all(Object.values(mongoose.models).map((m) => m.init())); }
