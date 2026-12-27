import { expect, test } from '@playwright/test';
import { context, importCards, localCards, newDeck, offlineReady, onboard, reviewAll, serverExport, signIn, signUp, synced } from '../lib/app';

const twenty = Array.from({ length: 20 }, (_, i) => [`Question ${i + 1}`, `Answer ${i + 1}`] as [string, string]);
type Data = { reviewLog: { id: string; kind: string; cardId: string }[]; card: { id: string; units: { due: number; reps: number }[] }[] };

test('with no network, a cold start opens the app, 20 cards are reviewed, and each syncs once', async ({ browser }) => {
  const ctx = await context(browser), page = await ctx.newPage();
  await signUp(page); await onboard(page); await importCards(page, await newDeck(page, 'Twenty'), twenty);
  await page.goto('/today'); await synced(page); await offlineReady(page); await page.reload(); await offlineReady(page);
  await page.close(); await ctx.setOffline(true);

  const cold = await ctx.newPage(); await cold.goto('/today');
  await expect(cold.getByRole('heading', { name: '20 cards are ready' })).toBeVisible();
  await cold.getByRole('link', { name: 'Start review' }).click();
  expect(await reviewAll(cold)).toBe(20);
  // Closing the app right away must not lose anything.
  await cold.close();
  const again = await ctx.newPage(); await again.goto('/statistics');
  await expect(again.getByText('20 reviews on 1 day in the last 30 days.')).toBeVisible();
  await expect(again.getByTestId('sync-status').first()).toHaveAttribute('data-pending', '20');

  // The first answer from the server gets lost on the way, so the app has to send the same reviews again.
  let lost = 0;
  await again.route('**/api/sync/push', async (r) => { if (lost++) return r.continue(); await r.fetch(); await r.abort('connectionreset'); });
  await ctx.setOffline(false);
  await synced(again); expect(lost).toBeGreaterThan(1);
  const data = await serverExport(again) as Data;
  expect(data.reviewLog).toHaveLength(20); expect(new Set(data.reviewLog.map((l) => l.cardId)).size).toBe(20);
  expect(data.card.every((c) => c.units[0]!.reps === 1)).toBe(true);
  await ctx.close();
});

test('one card reviewed offline on two devices ends the same on both', async ({ browser }) => {
  const a = await context(browser), b = await context(browser), pa = await a.newPage(), pb = await b.newPage();
  const email = await signUp(pa); await onboard(pa); await importCards(pa, await newDeck(pa, 'Shared'), [['Only card', 'One answer']]); await pa.goto('/today'); await synced(pa); await offlineReady(pa);
  await signIn(pb, email); await expect(pb.getByRole('heading', { name: '1 card is ready' })).toBeVisible(); await synced(pb); await offlineReady(pb);
  for (const [ctx, page, key] of [[a, pa, '1'], [b, pb, '4']] as const) {
    await page.goto('/review'); await expect(page.getByTestId('slab')).toBeVisible(); await ctx.setOffline(true);
    await page.keyboard.press('Space'); await page.keyboard.press(key); await page.waitForTimeout(400);
  }
  await b.setOffline(false); await pb.goto('/today'); await synced(pb);
  await a.setOffline(false); await pa.goto('/today'); await synced(pa);
  await pb.reload(); await synced(pb);
  const units = async () => { const x = await localCards(pa), y = await localCards(pb), s = (await serverExport(pa) as Data).card; return [x[0]!.units[0], y[0]!.units[0], s[0]!.units[0]].map((u) => JSON.stringify(u, Object.keys(u!).sort())); };
  await expect.poll(async () => new Set(await units()).size, { timeout: 15_000 }).toBe(1);
  const data = await serverExport(pa) as Data;
  expect(data.reviewLog).toHaveLength(2); expect(data.card[0]!.units[0]!.reps).toBe(2);
  await a.close(); await b.close();
});

test('cards written offline are kept and sent later', async ({ browser }) => {
  const ctx = await context(browser), page = await ctx.newPage();
  await signUp(page); await onboard(page); const deck = await newDeck(page, 'Train'); await page.goto('/decks'); await synced(page); await offlineReady(page); await page.reload(); await offlineReady(page);
  await ctx.setOffline(true); await page.goto(`/decks/${deck}/cards/new`);
  await page.getByRole('textbox', { name: 'Front' }).fill('Written offline'); await page.getByRole('textbox', { name: 'Back' }).fill('Yes'); await page.getByRole('button', { name: 'Add card' }).click();
  await expect(page.getByText('1 added')).toBeVisible(); await page.goto('/materials/add'); await expect(page.getByText(/connection/i).first()).toBeVisible();
  await ctx.setOffline(false); await synced(page);
  expect((await serverExport(page) as { card: { front: string }[] }).card.map((c) => c.front)).toEqual(['Written offline']);
  await ctx.close();
});
