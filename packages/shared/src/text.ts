export function normalizeText(s: string): string {
  return s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
export function tokens(s: string): string[] {
  const n = normalizeText(s);
  return n ? n.split(' ') : [];
}
const STOP = new Set('a an the of in on at to for and or is are was were be by with from as it its this that these those what which who how why when where does do did can into not'.split(' '));
export function keywords(s: string): string[] {
  return tokens(s).filter((t) => !STOP.has(t) && (t.length > 1 || /\p{N}/u.test(t) || /[^\x00-\x7f]/.test(t)));
}

export function similarity(a: string, b: string): number {
  const x = new Set(keywords(a)), y = new Set(keywords(b));
  if (!x.size || !y.size) return normalizeText(a) === normalizeText(b) ? 1 : 0;
  let shared = 0;
  for (const t of x) if (y.has(t)) shared++;
  return shared / (x.size + y.size - shared);
}
export const isDuplicate = (a: string, b: string) => normalizeText(a) === normalizeText(b) || similarity(a, b) >= 0.8;

/** Whether `quote` really appears in `text`, allowing for small differences in punctuation and line breaks. */
export function quoteSupported(quote: string, text: string): boolean {
  const q = normalizeText(quote);
  if (!q) return false;
  const t = normalizeText(text);
  if (t.includes(q)) return true;
  const words = q.split(' ');
  if (words.length < 4) return false;
  const grams = words.length - 2;
  let hit = 0;
  for (let i = 0; i < grams; i++) if (t.includes(words.slice(i, i + 3).join(' '))) hit++;
  return hit / grams >= 0.6;
}

/** Duplicate cards inside one deck, grouped by near-identical question. */
export function findDuplicates<T extends { id: string; front: string }>(cards: readonly T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const c of cards) {
    const key = [...new Set(keywords(c.front))].sort().join(' ') || normalizeText(c.front);
    if (key) (groups.get(key) ?? groups.set(key, []).get(key)!).push(c);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
export const estimateTokens = (chars: number) => Math.ceil(chars / 3.6);
