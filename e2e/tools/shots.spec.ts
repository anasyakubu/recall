import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { signIn } from '../lib/app';

/** Saves every screen at three widths in light and dark, using the demo account from `pnpm seed`. */
const OUT = resolve(import.meta.dirname, '../../.local/screenshots');
const only = process.env.SHOTS?.split(',');
for (const width of [360, 768, 1440]) for (const theme of ['light', 'dark'] as const) {
  test(`${width} ${theme}`, async ({ browser }) => {
    test.setTimeout(150_000);
    const dir = resolve(OUT, `${width}-${theme}`); mkdirSync(dir, { recursive: true });
    const phone = width === 360, ctx = await browser.newContext({ viewport: { width, height: phone ? 760 : width === 768 ? 1024 : 900 }, colorScheme: theme, hasTouch: phone, isMobile: phone, deviceScaleFactor: 1 });
    const page = await ctx.newPage(), problems: string[] = [];
    page.on('pageerror', (e) => problems.push(`${page.url()} ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !/GL Driver|40[014]|422/.test(m.text())) problems.push(`${page.url()} ${m.text().slice(0, 300)}`); });
    const shot = async (name: string, full = true) => {
      await page.waitForTimeout(450);
      const wide = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('body *')].filter((e) => !e.closest('.overflow-x-auto, .overflow-y-auto, .overflow-hidden, .truncate, [role=tablist], .sr-only, dialog, canvas, svg') && getComputedStyle(e).position !== 'fixed').map((e) => Math.round(e.getBoundingClientRect().right - document.documentElement.clientWidth))));
      if (wide > 0) problems.push(`${name} scrolls sideways by ${wide}px`);
      if (!only || only.some((o) => name.startsWith(o))) await page.screenshot({ path: `${dir}/${name}.png`, fullPage: full });
    };
    const first = async (p: Page, path: string, link: RegExp) => { await p.goto(path); await p.locator('main a').filter({ hasText: link }).first().click(); };

    if (!only || only.includes('01')) {
      await page.goto('/'); await page.waitForTimeout(2200); await shot('01-landing', false);
      for (const [i, p] of [0.3, 0.55, 1].entries()) { await page.evaluate((x) => scrollTo(0, innerHeight * 2.8 * x), p); await page.waitForTimeout(1300); await shot(`01-landing-${i + 2}`, false); }
      for (const [i, sel] of ['#trail', '#offline', 'footer'].entries()) { await page.locator(sel).scrollIntoViewIfNeeded(); await page.evaluate((s) => document.querySelector(s)!.scrollIntoView({ block: s === 'footer' ? 'end' : 'start' }), sel); await page.waitForTimeout(1700); await shot(`01-landing-${i + 5}`, false); }
    }
    for (const [name, path] of [['02-sign-up', '/sign-up'], ['03-sign-in', '/sign-in'], ['05-reset', '/reset-password?token=old'], ['06-verify', '/verify-email?token=old'], ['07-privacy', '/privacy'], ['08-missing', '/nothing-here']] as const) { await page.goto(path); await page.waitForTimeout(400); await shot(name); }

    await signIn(page, 'demo@example.com'); await expect(page.getByRole('heading', { level: 1 })).toContainText(/ready|done|due/i, { timeout: 20_000 });
    await shot('10-today');
    await page.goto('/materials'); await shot('11-materials');
    await page.goto('/materials/add'); await shot('12-add');
    await first(page, '/materials', /Cell biology/); await shot('13-material');
    for (const tab of await page.getByRole('tab').all()) { const n = (await tab.textContent())!.toLowerCase().replace(/\W+/g, '-'); await tab.click(); await shot(`13-material-${n}`); }
    const material = page.url().split('/').pop()!.split('?')[0]!;
    await page.goto(`/generate?materials=${material}`); await shot('14-generate');
    await page.goto('/drafts'); await shot('15-drafts');
    await page.goto('/decks'); await shot('16-decks');
    await first(page, '/decks', /Cell biology/); await shot('17-deck');
    const deck = page.url().split('/').pop()!.split('?')[0]!;
    await page.goto(`/decks/${deck}/cards/new`); await page.getByRole('textbox', { name: 'Front' }).fill('Magnification formula'); await page.getByRole('textbox', { name: 'Back' }).fill('$\\dfrac{\\text{image}}{\\text{actual}}$'); await shot('18-editor');
    await page.goto(`/decks/${deck}/import`); await shot('19-import');
    await page.goto('/review'); await page.waitForTimeout(500); await shot('20-review', false);
    await page.getByRole('button', { name: 'Show answer' }).click(); await page.waitForTimeout(500); await shot('21-answer', false);
    await page.goto('/quizzes'); await shot('22-quizzes');
    await page.goto('/quizzes/new'); await shot('23-builder');
    await first(page, '/quizzes', /Cell biology/); await page.waitForTimeout(300); await shot('24-quiz');
    await page.goto('/statistics'); await shot('26-statistics');
    await page.goto('/settings'); await shot('27-settings');
    expect(problems).toEqual([]);
  });
}
