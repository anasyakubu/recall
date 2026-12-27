/** Cloze syntax: {{c1::hidden text::optional hint}} */
const CLOZE = /\{\{c(\d{1,3})::([\s\S]*?)(?:::([\s\S]*?))?\}\}/g;

export function clozeNumbers(text: string): number[] {
  return [...new Set([...text.matchAll(CLOZE)].map((m) => Number(m[1])))].sort((a, b) => a - b);
}
/** Replaces the gap being tested with `hidden` and leaves other gaps readable. */
export function renderCloze(text: string, ord: number, side: 'question' | 'answer'): string {
  return text.replace(CLOZE, (_, n: string, body: string, hint?: string) => {
    if (Number(n) !== ord) return body;
    return side === 'question' ? `==[${hint?.trim() || '...'}]==` : `==${body}==`;
  });
}
export const clozeToPlain = (text: string) => text.replace(CLOZE, (_, _n, body: string) => body);
export function nextClozeNumber(text: string): number {
  const all = clozeNumbers(text);
  return all.length ? Math.max(...all) + 1 : 1;
}
