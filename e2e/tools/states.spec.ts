import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { addCards, newDeck, offlineReady, reviewAll, signUp, synced, upload } from '../lib/app';

/** Screens that the demo account does not show: a new person's first steps, empty and offline states, a quiz from start to end. */
const OUT = resolve(import.meta.dirname, '../../.local/screenshots');
for (const width of [360, 768, 1440]) for (const theme of ['light', 'dark'] as const) {
  test(`${width} ${theme}`, async ({ browser }) => {
    test.setTimeout(100_000);
    const dir = resolve(OUT, `${width}-${theme}`); mkdirSync(dir, { recursive: true });
    const phone = width === 360, ctx = await browser.newContext({ viewport: { width, height: phone ? 760 : width === 768 ? 1024 : 900 }, colorScheme: theme, hasTouch: phone, isMobile: phone }), page = await ctx.newPage(), problems: string[] = [];
    page.on('pageerror', (e) => problems.push(`${page.url()} ${e.message}`));
    const shot = async (name: string, full = true) => { await page.waitForTimeout(400); if (await page.evaluate(() => document.documentElement.scrollWidth > screen.width || [...document.querySelectorAll('main button, main a, main section')].some((e) => e.getBoundingClientRect().right > screen.width + 1 && !e.closest('.overflow-x-auto, [role=tablist], .sr-only') && getComputedStyle(e).position !== 'absolute'))) problems.push(`${name} scrolls sideways`); await page.screenshot({ path: `${dir}/${name}.png`, fullPage: full }); };

    await signUp(page); await expect(page.getByLabel('Subject, course or exam')).toBeVisible(); await shot('30-welcome-1');
    await page.getByLabel('Subject, course or exam').fill('Biology'); await page.getByRole('button', { name: 'Continue' }).click(); await shot('30-welcome-2');
    await page.getByText('20, steady').click(); await page.getByRole('button', { name: 'Continue' }).click(); await shot('30-welcome-3');
    await page.getByRole('button', { name: 'Continue' }).click(); await shot('30-welcome-4'); await page.getByRole('button', { name: 'Write my own cards' }).click(); await page.waitForURL(/new=1/); await shot('31-new-deck', false);
    for (const [n, p] of [['32-empty-today', '/today'], ['32-empty-materials', '/materials'], ['32-empty-decks', '/decks'], ['32-empty-quizzes', '/quizzes'], ['32-empty-statistics', '/statistics'], ['32-empty-drafts', '/drafts'], ['32-empty-review', '/review']] as const) { await page.goto(p); await shot(n); }
    for (const s of ['study', 'reminders', 'appearance', 'account', 'data']) { await page.goto(`/settings/${s}`); await shot(`33-settings-${s}`); }

    const deck = await newDeck(page, 'Cell biology'); await addCards(page, deck, [['What is osmosis?', 'Water moving across a membrane'], ['What is diffusion?', 'Particles spreading out'], ['Where is DNA kept?', 'In the nucleus']]);
    await page.goto('/review'); await reviewAll(page); await page.waitForTimeout(1500); await shot('34-summary', false);
    await page.goto('/materials/add'); await upload(page, 'cell-biology.pdf'); await page.getByLabel('Choose files').setInputFiles([{ name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7 no') }, { name: 'old.doc', mimeType: 'application/msword', buffer: Buffer.from('x') }]);
    await page.getByRole('link', { name: 'Open', exact: true }).waitFor({ timeout: 30_000 }); await expect(page.getByTestId('upload').filter({ hasText: 'broken' })).toHaveAttribute('data-stage', 'failed', { timeout: 20_000 }); await shot('35-uploads');
    await page.getByRole('link', { name: 'See options' }).click(); await shot('36-failed-material');
    await page.goto('/materials/add'); await upload(page, 'economics-notes.jpg'); await page.getByRole('link', { name: 'Check text' }).click({ timeout: 30_000 }); await page.waitForTimeout(400); await shot('37-check-text');
    await page.goto('/materials'); await page.locator('main a').filter({ hasText: /cell.biology/i }).first().click(); await page.waitForURL(/materials\/[0-9a-f-]{36}/); const material = new URL(page.url()).pathname.split('/').pop();
    await page.goto(`/generate?materials=${material}&kind=quiz`); await page.getByRole('button', { name: 'Make a quiz' }).click(); await page.locator('main a[href^="/quizzes/"]').first().click({ timeout: 30_000 }); await page.getByRole('button', { name: 'Start quiz' }).click(); await shot('38-question', false);
    const kinds = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const typed = page.getByRole('textbox', { name: 'Your answer' }), kind = await typed.isVisible() ? 'typed' : 'choice';
      if (kind === 'typed') await typed.fill('something'); else await page.locator('[data-option] input').nth(i % 2).check();
      await page.getByRole('button', { name: 'Check answer' }).click(); await expect(page.getByTestId('feedback')).toBeVisible(); if (!kinds.has(kind)) { kinds.add(kind); await shot(`39-feedback-${kind}`, false); }
      if (await page.getByRole('button', { name: 'See results' }).isVisible()) { await page.getByRole('button', { name: 'See results' }).click(); break; }
      await page.getByRole('button', { name: 'Next question' }).click();
    }
    await page.waitForURL(/results/); await page.waitForTimeout(600); await shot('40-results');
    await page.goto('/today'); await synced(page); await offlineReady(page); await ctx.setOffline(true); await page.reload(); await shot('41-offline-today'); await page.goto('/materials/add'); await shot('41-offline-add'); await page.goto('/quizzes/new'); await shot('41-offline-quiz');
    await ctx.close(); expect(problems).toEqual([]);
  });
}
