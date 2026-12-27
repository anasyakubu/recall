import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

export const SAMPLES = resolve(import.meta.dirname, '../../samples');
export const PASSWORD = 'correct horse battery';
const mailDir = resolve(import.meta.dirname, '../..', process.env.E2E_LOCAL_DIR ?? '.local/e2e', 'mail');
export const newEmail = () => `student-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;

/** Local mail is written to disk. Returns the newest message to this address that contains the link. */
export async function mailLink(to: string, path: string): Promise<string> {
  for (let i = 0; i < 60; i++) {
    if (existsSync(mailDir)) for (const f of readdirSync(mailDir).map((n) => resolve(mailDir, n)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)) {
      const text = readFileSync(f, 'utf8'); if (!text.includes(to)) continue;
      const m = new RegExp(`https?://[^\\s"\\\\<>]+${path}[^\\s"\\\\<>]*`).exec(text); if (m) return m[0].replaceAll('&amp;', '&');
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`No mail to ${to} with ${path}`);
}
export async function signUp(page: Page, email = newEmail()): Promise<string> {
  await page.goto('/sign-up');
  await page.getByLabel('Email').fill(email); await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: /check your email|inbox/i })).toBeVisible();
  const link = new URL(await mailLink(email, '/verify-email')); await page.goto(link.pathname + link.search);
  await page.waitForURL(/\/welcome/);
  return email;
}
export async function onboard(page: Page, to: 'Add material' | 'Write my own cards' = 'Write my own cards') {
  await page.getByLabel('Subject, course or exam').fill('Biology'); await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByText('10, light').click(); await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('switch').click(); await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: to }).click(); await page.waitForURL(to === 'Add material' ? /materials\/add/ : /decks\?new=1/);
}
export async function signIn(page: Page, email: string) {
  await page.goto('/sign-in'); await page.getByLabel('Email').fill(email); await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click(); await page.waitForURL(/today|welcome/);
}
export async function newDeck(page: Page, title: string) {
  if (!page.url().includes('/decks?new=1')) await page.goto('/decks?new=1');
  await page.getByRole('dialog').getByLabel('Name').fill(title); await page.getByRole('button', { name: 'Create deck' }).click();
  await page.waitForURL(/\/decks\/[0-9a-f-]{36}$/); return page.url().split('/').pop()!;
}
export async function addCards(page: Page, deckId: string, cards: [string, string][]) {
  await page.goto(`/decks/${deckId}/cards/new`);
  for (const [q, a] of cards) { await page.getByRole('textbox', { name: 'Front' }).fill(q); await page.getByRole('textbox', { name: 'Back' }).fill(a); await page.getByRole('button', { name: 'Add card' }).click(); await expect(page.getByRole('textbox', { name: 'Front' })).toHaveValue(''); }
}
export const synced = (page: Page) => expect(page.getByTestId('sync-status').first()).toHaveAttribute('data-pending', '0', { timeout: 20_000 });
export const upload = (page: Page, ...names: string[]) => page.getByLabel('Choose files').setInputFiles(names.map((n) => resolve(SAMPLES, n)));
/** Reads the server's own copy, to compare with what a device shows. */
export async function serverExport(page: Page): Promise<Record<string, unknown[]>> {
  return page.evaluate(async () => { const s = await (await fetch('/api/auth/refresh', { method: 'POST', headers: { 'X-Recall-Request': '1', 'Content-Type': 'application/json' }, body: '{}' })).json() as { accessToken: string }; return await (await fetch('/api/account/export', { headers: { Authorization: `Bearer ${s.accessToken}` } })).json() as Record<string, unknown[]>; });
}
export const context = (browser: Browser, o = {}): Promise<BrowserContext> => browser.newContext({ serviceWorkers: 'allow', ...o });

/** Imports cards from a spreadsheet file, the quickest way to a full deck. */
export async function importCards(page: Page, deckId: string, rows: [string, string][]) {
  await page.goto(`/decks/${deckId}/import`);
  await page.locator('input[type=file]').setInputFiles({ name: 'cards.csv', mimeType: 'text/csv', buffer: Buffer.from(`Front,Back\n${rows.map((r) => r.join(',')).join('\n')}`) });
  await page.getByRole('button', { name: `Add ${rows.length} card${rows.length === 1 ? '' : 's'}` }).click(); await page.waitForURL(/\/decks\/[0-9a-f-]+$/);
}
/** Rates every card in the session with the keyboard and returns how many ratings were given. */
export async function reviewAll(page: Page, key: '1' | '2' | '3' | '4' = '4'): Promise<number> {
  let n = 0;
  await expect(page.locator('[data-testid=slab]:not([inert])')).toBeVisible();
  while (!(await page.getByTestId('summary').isVisible())) {
    await page.keyboard.press('Space'); await expect(page.locator('[data-rating]').first()).toBeEnabled(); await page.keyboard.press(key); n++;
    if (n > 200) throw new Error('The session does not end');
  }
  return n;
}
/** Waits until the app can start without a network. */
export async function offlineReady(page: Page) {
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 20_000 }).toBe(true);
}
export interface Unit { ord: number; due: number; reps: number; stability: number; state: number }
export const localCards = (page: Page) => page.evaluate(async () => {
  const name = (await indexedDB.databases()).map((d) => d.name!).find((n) => n.startsWith('recall_'))!;
  const db = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error!); });
  const rows = await new Promise<unknown[]>((ok) => { const r = db.transaction('card').objectStore('card').getAll(); r.onsuccess = () => ok(r.result); }); db.close();
  return rows as { id: string; front: string; units: Unit[] }[];
});
