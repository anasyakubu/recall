import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { addCards, newDeck, onboard, signUp, upload } from '../lib/app';

async function audit(page: Page, name: string) {
  // Colors are only right once entrances have ended.
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))));
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  return violations.map((v) => `${name}: ${v.id} at ${v.nodes.map((n) => `${n.target.join(' ')} (${n.any[0]?.message ?? n.all[0]?.message ?? ''})`).slice(0, 4).join(' | ')}`);
}

test('no accessibility violations on public pages, light and dark', async ({ page }) => {
  const found: string[] = [];
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    for (const path of ['/', '/sign-in', '/sign-up', '/privacy', '/reset-password?token=x', '/nowhere']) { await page.goto(path); await expect(page.getByRole('heading', { level: 1 })).toBeVisible(); found.push(...await audit(page, `${path} ${colorScheme}`)); }
  }
  expect(found).toEqual([]);
});

test('no accessibility violations inside the app, light and dark, wide and narrow', async ({ page }) => {
  test.setTimeout(100_000);
  const found: string[] = [];
  await signUp(page); await expect(page.getByLabel('Subject, course or exam')).toBeVisible(); await page.waitForTimeout(600); found.push(...await audit(page, 'welcome')); await onboard(page);
  const deck = await newDeck(page, 'Cells'); await addCards(page, deck, [['What is osmosis?', 'Water moving'], ['What is diffusion?', 'Spreading']]);
  await page.goto('/materials/add'); await upload(page, 'cell-biology.pdf'); await page.getByRole('link', { name: 'Open', exact: true }).click({ timeout: 30_000 }); await expect(page).toHaveURL(/materials\/[0-9a-f-]{36}/);
  const material = new URL(page.url()).pathname;
  await page.goto(`/generate?materials=${material.split('/').pop()}`); await page.getByRole('button', { name: 'Make flashcards' }).click(); await page.getByRole('link', { name: 'Check cards' }).first().waitFor({ timeout: 30_000 });
  const screens = ['/today', '/materials', '/materials/add', material, `/generate?materials=${material.split('/').pop()}`, '/drafts', '/decks', `/decks/${deck}`, `/decks/${deck}/cards/new`, `/decks/${deck}/import`, '/review', '/quizzes', '/quizzes/new', '/statistics', '/settings', '/settings/study', '/settings/reminders', '/settings/account'];
  for (const [colorScheme, size] of [['light', { width: 1280, height: 800 }], ['dark', { width: 360, height: 760 }]] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' }); await page.setViewportSize(size);
    for (const path of screens) {
      await page.goto(path); await expect(page.getByRole('heading', { level: 1 }).first()).toBeAttached(); await page.waitForTimeout(150);
      found.push(...await audit(page, `${path} ${colorScheme}`));
      if (path === '/review') { await page.keyboard.press('Space'); await expect(page.locator('[data-rating]').first()).toBeEnabled(); found.push(...await audit(page, `answer ${colorScheme}`)); }
    }
  }
  expect(found).toEqual([]);
});

test('the landing page explains itself without WebGL and without motion', async ({ browser }) => {
  for (const setup of ['no-webgl', 'reduced'] as const) {
    const page = await browser.newPage({ reducedMotion: setup === 'reduced' ? 'reduce' : 'no-preference' }), loaded: string[] = [];
    page.on('request', (r) => loaded.push(r.url()));
    if (setup === 'no-webgl') await page.addInitScript(() => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, k: string, ...a: unknown[]) { return k.startsWith('webgl') ? null : (get as (...x: unknown[]) => unknown).call(this, k, ...a); } as typeof get; });
    await page.goto('/'); await expect(page.getByTestId('still')).toBeVisible(); await expect(page.getByText('One card over two months.')).toBeVisible();
    await page.waitForTimeout(800); expect(loaded.filter((u) => /hero3d/.test(u))).toEqual([]); expect(await page.locator('canvas').count()).toBe(0);
    await page.close();
  }
});

test('the 3D scene loads after the text and stops drawing off screen', async ({ page }) => {
  await page.addInitScript(() => { const w = window as unknown as { draws: number }; w.draws = 0; const p = WebGL2RenderingContext.prototype, d = p.drawElements; p.drawElements = function (...a) { w.draws++; d.apply(this, a); }; });
  await page.goto('/'); await expect(page.locator('canvas')).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => scrollTo(0, innerHeight * 1.5)); await expect(page.getByText('Tomorrow it comes back')).toBeVisible();
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight)); await page.waitForTimeout(1200);
  const draws = () => page.evaluate(() => (window as unknown as { draws: number }).draws), before = await draws(); expect(before).toBeGreaterThan(0);
  await page.waitForTimeout(700); expect(await draws()).toBe(before);
});

test('a session works with the keyboard alone, and a failed job can be tried again', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await signUp(page); await onboard(page);
  await addCards(page, await newDeck(page, 'Keys'), [['One', '1'], ['Two', '2']]);
  await page.goto('/today'); await expect(page.getByRole('link', { name: 'Start review' })).toBeVisible();
  await page.keyboard.press('Tab'); await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused(); await page.keyboard.press('Enter');
  for (let i = 0; i < 6 && !(await page.getByRole('link', { name: 'Start review' }).evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press('Tab');
  await page.keyboard.press('Enter'); await page.waitForURL(/review/);
  for (const answer of ['1', '2']) { await expect(page.locator('[data-testid=slab]:not([inert])')).toBeVisible(); await page.keyboard.press('Space'); await expect(page.getByTestId('announce')).toContainText(`Answer: ${answer}`); await page.keyboard.press('4'); }
  await expect(page.getByTestId('summary')).toBeVisible();

  const job = { id: '00000000-0000-4000-8000-000000000001', kind: 'cards', status: 'failed', materialIds: [], deckIds: [], progress: { done: 1, total: 3 }, result: null, error: { code: 'ai_down', message: 'The AI service did not answer.', retryable: true }, createdAt: Date.now(), updatedAt: Date.now() };
  let retried = '';
  await page.route('**/api/jobs', (r) => r.fulfill({ json: { jobs: [job] } })); await page.route('**/api/jobs/*/retry', (r) => { retried = r.request().url(); return r.fulfill({ json: { job: { ...job, status: 'queued', error: null } } }); });
  await page.goto('/today'); await expect(page.getByText('The AI service did not answer.')).toBeVisible(); await page.getByRole('button', { name: 'Try again' }).click();
  await expect.poll(() => retried).toContain(job.id);
});

test('a finger can swipe a card right for Good, left for Again, or let it go', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true }), page = await ctx.newPage(), cdp = await ctx.newCDPSession(page);
  await signUp(page); await onboard(page); await addCards(page, await newDeck(page, 'Swipes'), [['First **bold**', 'Answer one'], ['Second', 'Answer two']]);
  await page.goto('/review'); const live = page.locator('[data-testid=slab]:not([inert])');
  await expect(live.locator('strong')).toHaveText('bold');
  const swipe = async (dx: number, dy = 0) => {
    const at = { x: 195, y: 350 }; await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
    for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: at.x + (dx * i) / 10, y: at.y + (dy * i) / 10 }] }); await page.waitForTimeout(16); }
    if (Math.abs(dx) > 60) expect(await live.evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).m41)).not.toBe(0);
    await page.waitForTimeout(120); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  await page.getByRole('button', { name: 'Show answer' }).tap(); await expect(page.locator('[data-rating]').first()).toBeVisible();
  await swipe(60); await page.waitForTimeout(600); await expect(live).toContainText('First'); expect(await live.evaluate((e) => Math.abs(new DOMMatrix(getComputedStyle(e).transform).m41))).toBeLessThan(1);
  await swipe(170); await expect(page.getByTestId('announce')).toContainText('Good.'); await expect(live).toContainText('Second');
  await page.getByRole('button', { name: 'Show answer' }).tap(); await expect(page.locator('[data-rating]').first()).toBeVisible();
  await swipe(-170); await expect(page.getByTestId('announce')).toContainText('Again.');
  await ctx.close();
});
