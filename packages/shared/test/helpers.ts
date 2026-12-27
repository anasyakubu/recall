import type { Card, RatingLog, Settings } from '../src/index.js';
import { DEFAULT_SETTINGS, deriveUnits, type ReviewLog } from '../src/index.js';
let n = 0;
export const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
export const settings: Settings = { ...DEFAULT_SETTINGS, timezone: 'UTC' };
export const at = (iso: string) => Date.parse(iso);
export function rate(cardId: string, rating: number, when: string | number, ord = 0, id = uuid()): RatingLog {
  return { id, kind: 'rating', cardId, ord, rating, reviewedAt: typeof when === 'number' ? when : at(when), durationMs: 5000, retention: 0.9, deviceId: 'd' };
}
export function card(p: Partial<Card> = {}, logs: ReviewLog[] = []): Card {
  const base = { id: uuid(), clock: {}, deckId: 'deck', type: 'basic' as const, front: 'Q', back: 'A', frontImageId: null, backImageId: null, tags: [], suspended: false, source: null, createdAt: at('2026-01-01T00:00:00Z'), deletedAt: null, units: [], ...p };
  return { ...base, units: deriveUnits(base, logs.filter((l) => l.cardId === base.id)) };
}
