import type { Clock } from './entities.js';

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${stable((value as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(value) ?? 'null';
}

/** Whether an incoming field value beats the stored one. Equal times fall back to comparing values, so order of arrival never matters. */
export function wins(incoming: unknown, incomingAt: number, current: unknown, currentAt: number): boolean {
  if (incomingAt !== currentAt) return incomingAt > currentAt;
  return stable(incoming) > stable(current);
}

export interface Clocked { clock: Clock }

/** Last write wins, per field. Returns the fields that changed and leaves the inputs alone. */
export function mergeFields<T extends Clocked>(current: T, patch: Record<string, unknown>, clock: Clock): { next: T; changed: string[] } {
  const next = { ...current, clock: { ...current.clock } } as T & Record<string, unknown>;
  const changed: string[] = [];
  for (const [field, value] of Object.entries(patch)) {
    const at = clock[field];
    if (at === undefined) continue;
    if (wins(value, at, (current as Record<string, unknown>)[field], current.clock[field] ?? -1)) {
      (next as Record<string, unknown>)[field] = value;
      next.clock[field] = at;
      changed.push(field);
    }
  }
  return { next, changed };
}

/**
 * Folds a server document into a local one. Server-owned fields always come from the server.
 * Fields with a clock keep whichever side is newer, so unsent local edits survive a pull.
 */
export function mergeServerDoc<T extends Clocked & { id: string }>(local: T | undefined, server: T): T {
  if (!local) return server;
  const patch: Record<string, unknown> = {};
  for (const field of Object.keys(local.clock)) patch[field] = (local as Record<string, unknown>)[field];
  return mergeFields(server, patch, local.clock).next;
}
