import { expect, test, type Browser, type Page } from '@playwright/test';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { importCards, newDeck, onboard, signUp } from '../lib/app';

const learner = async (page: Page) => { await signUp(page); await onboard(page); await importCards(page, await newDeck(page, 'Biology'), Array.from({ length: 12 }, (_, i) => [`Question **${i + 1}**`, `Answer ${i + 1}`] as [string, string])); };

/** Measures the budgets on the production build. Run `pnpm build` first. */
test.describe.configure({ mode: 'serial' });
const DIST = resolve(import.meta.dirname, '../../apps/web/dist'), rows: string[] = [];
const kb = (n: number) => `${(n / 1000).toFixed(1)} KB`;
const zipped = (path: string) => gzipSync(readFileSync(resolve(DIST, path.replace(/^\//, '')))).length;

/** A middling phone on slow 4G: four times slower CPU, 1.6 Mbit/s, 150 ms round trips. */
async function phone(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 823 }, deviceScaleFactor: 1.75, isMobile: true, hasTouch: true, serviceWorkers: 'block' }), page = await ctx.newPage(), cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 0.75e6 / 8 }); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.addInitScript(() => { const w = window as unknown as { lcp: number; cls: number }; w.lcp = 0; w.cls = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) w.lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true }); new PerformanceObserver((l) => { for (const e of l.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) w.cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); });
  return { ctx, page };
}
test('landing page', async ({ browser }) => {
  const lcp: number[] = [], cls: number[] = [];
  for (let i = 0; i < 3; i++) {
    const { ctx, page } = await phone(browser); await page.goto('/'); await page.waitForTimeout(4500);
    const m = await page.evaluate(() => { const w = window as unknown as { lcp: number; cls: number }; return [w.lcp, w.cls] as const; }); lcp.push(m[0]); cls.push(m[1]); await ctx.close();
  }
  const mid = lcp.sort((a, b) => a - b)[1]!, worst = Math.max(...cls);
  rows.push(`Landing LCP, slow 4G and 4x slower CPU, median of 3: ${Math.round(mid)} ms (all: ${lcp.map(Math.round).join(', ')})`, `Landing CLS, worst of 3: ${worst.toFixed(4)}`);
  expect(mid).toBeLessThan(2500); expect(worst).toBeLessThan(0.1);
});
test('signed-in JavaScript', async ({ browser }) => {
  const page = await browser.newPage({ serviceWorkers: 'block' }); await learner(page);
  for (const path of ['/today', '/review', '/statistics']) {
    const files = new Set<string>(), add = (r: { url(): string }) => { const u = new URL(r.url()); if (/\/assets\/.*\.js$/.test(u.pathname)) files.add(u.pathname); };
    page.on('request', add); await page.goto(path); await page.waitForTimeout(1200); page.off('request', add);
    const size = (l: string[]) => l.reduce((n, f) => n + zipped(f), 0), extra = [...files].filter((f) => f.includes('/rich-text-')), total = size([...files]) - size(extra);
    // The formatting engine is only fetched when a card on the screen uses formatting, so it is counted on its own.
    rows.push(`JavaScript loaded on ${path}, gzip: ${kb(total)}${extra.length ? `, and ${kb(size(extra))} more because these cards use formatting` : ''}`); expect(total).toBeLessThan(250_000);
  }
  const all = readdirSync(resolve(DIST, 'assets')).filter((f) => f.endsWith('.js')).map((f) => [f, zipped(`assets/${f}`)] as const).sort((a, b) => b[1] - a[1]);
  rows.push(`Largest chunks, gzip: ${all.slice(0, 5).map(([f, n]) => `${f.replace(/-[\w-]{8}\.js$/, '')} ${kb(n)}`).join(', ')}`);
});
test('card flip', async ({ browser }) => {
  const page = await browser.newPage(), cdp = await page.context().newCDPSession(page); await learner(page);
  for (const rate of [1, 4]) {
    await page.goto('/review'); await expect(page.locator('[data-testid=slab]:not([inert])')).toBeVisible(); await page.waitForTimeout(800); await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    const gaps: number[] = [];
    for (let i = 0; i < 6; i++) {
      const done = page.evaluate(() => new Promise<number[]>((ok) => { const t: number[] = [], s = performance.now(), f = (x: number) => { t.push(x); if (performance.now() - s < 500) requestAnimationFrame(f); else ok(t.slice(1).map((v, j) => v - t[j]!)); }; requestAnimationFrame(f); }));
      await page.keyboard.press('Space'); gaps.push(...await done); await page.waitForTimeout(150);
    }
    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length, late = gaps.filter((g) => g > 25).length / gaps.length;
    rows.push(`Card flip at ${rate}x slower CPU: ${(1000 / mean).toFixed(1)} frames a second, ${(late * 100).toFixed(1)}% late frames (${gaps.length} frames)`);
    if (rate === 1) expect(1000 / mean).toBeGreaterThan(55);
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
});
test.afterAll(() => { console.log(rows.join('\n')); writeFileSync(resolve(import.meta.dirname, '../../.local/metrics.txt'), `${rows.join('\n')}\n`); });
