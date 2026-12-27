export const BLOCK_COLORS = ['sun', 'lilac', 'sage', 'coral', 'sky', 'sand'] as const;
export type BlockColor = (typeof BLOCK_COLORS)[number];

export const MATURE_DAYS = 21;
export const DAY_MS = 86_400_000;
export const MINUTE_MS = 60_000;

/** Time on one card counts up to this much, so a forgotten tab does not inflate study time. */
export const MAX_REVIEW_MS = 60_000;

/** Learning cards due this soon may be shown early when nothing else is left in a session. */
export const LEARN_AHEAD_MS = 20 * MINUTE_MS;

/** Fewer graded reviews than this and we do not show a retention figure. */
export const MIN_RETENTION_SAMPLE = 20;

export const LANGUAGES = [
  'Same as the material', 'English', 'French', 'Spanish', 'Portuguese', 'German', 'Italian', 'Arabic', 'Hausa', 'Igbo', 'Yoruba', 'Swahili', 'Hindi', 'Chinese (Simplified)', 'Japanese', 'Korean',
] as const;

export const MAX_PUSH_OPS = 200;
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const CARD_TYPES = ['basic', 'reversed', 'cloze'] as const;
