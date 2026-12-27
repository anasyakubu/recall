import type { Settings } from './entities.js';

// Kept apart from the schemas, so that the browser does not have to load the validator.
export const DEFAULT_SETTINGS: Settings = {
  name: '', studying: '', dailyGoal: 20, timezone: 'UTC', dayRollover: 4, retention: 0.9, newPerDay: 20, maxReviews: 200,
  reminders: { enabled: false, channels: ['email'], days: [0, 1, 2, 3, 4, 5, 6], time: '18:00', quietStart: '22:00', quietEnd: '07:00' },
  theme: 'system', onboardedAt: null,
};

export const ENTITY_DEFAULTS = {
  course: () => ({ name: 'Untitled', color: 'lilac', createdAt: 0, deletedAt: null }),
  deck: () => ({ title: 'Untitled', description: '', color: 'lilac', tags: [], courseId: null, archivedAt: null, createdAt: 0, deletedAt: null }),
  card: () => ({ deckId: '', type: 'basic', front: '', back: '', frontImageId: null, backImageId: null, tags: [], suspended: false, source: null, createdAt: 0, deletedAt: null }),
  attempt: () => ({ quizId: '', answers: {}, position: 0, timeLimitMs: null, elapsedMs: 0, startedAt: 0, completedAt: null, score: null, total: 0, deletedAt: null }),
} as const;
