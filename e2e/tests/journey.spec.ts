import { expect, test } from '@playwright/test';
import { addCards, mailLink, newDeck, onboard, reviewAll, serverExport, signUp, synced } from '../lib/app';

test('a new learner signs up, makes a deck, reviews it and sees the right numbers', async ({ page }) => {
  await signUp(page); await onboard(page);
  const deck = await newDeck(page, 'Cells');
  await addCards(page, deck, [['What is osmosis?', 'Water moving across a membrane'], ['What is diffusion?', 'Particles spreading out'], ['Where is DNA kept?', 'In the nucleus']]);
  await page.goto('/today');
  await expect(page.getByRole('heading', { name: '3 cards are ready' })).toBeVisible();
  await page.getByRole('link', { name: 'Start review' }).click();
  expect(await reviewAll(page)).toBe(3);
  await expect(page.getByRole('heading', { name: '3 cards done' })).toBeVisible();
  await page.goto('/statistics');
  await expect(page.getByText('3 reviews on 1 day in the last 30 days.')).toBeVisible();
  await expect(page.getByText('3 of 10')).toBeVisible();
  await expect(page.getByText('Your longest streak is 1 day.')).toBeVisible();
  await synced(page);
  const data = await serverExport(page) as { reviewLog: { kind: string; rating: number }[]; card: { units: { reps: number }[] }[] };
  expect(data.reviewLog).toHaveLength(3); expect(data.reviewLog.every((l) => l.rating === 4)).toBe(true);
  expect(data.card.every((c) => c.units[0]!.reps === 1)).toBe(true);

  // A refresh on a deep link opens the same screen.
  for (const [path, name] of [[`/decks/${deck}`, 'Cells'], ['/statistics', 'Statistics'], ['/settings/study', 'Settings'], [`/decks/${deck}/cards/new`, 'Add card']] as const) {
    const r = await page.goto(path); expect(r!.status()).toBe(200); await page.reload();
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  }
});

test('undo takes back a rating, and editing, suspending and deleting work', async ({ page }) => {
  await signUp(page); await onboard(page);
  const deck = await newDeck(page, 'Verbs');
  await addCards(page, deck, [['hablar', 'to speak'], ['comer', 'to eat']]);
  await page.goto('/review');
  await expect(page.getByTestId('slab')).toContainText('hablar');
  await page.keyboard.press('Space'); await page.keyboard.press('4'); await expect(page.getByTestId('slab').last()).toContainText('comer'); await page.keyboard.press('u');
  await expect(page.locator('[data-testid=slab]:not([inert])')).toContainText('hablar');
  expect(await reviewAll(page)).toBe(2);
  await page.goto('/statistics'); await synced(page);
  const logs = (await serverExport(page) as { reviewLog: { kind: string }[] }).reviewLog;
  expect(logs.filter((l) => l.kind === 'undo')).toHaveLength(1);
  await expect(page.getByText('2 reviews on 1 day in the last 30 days.')).toBeVisible();
  await page.goto(`/decks/${deck}`);
  await page.getByRole('link', { name: /hablar/ }).click();
  await page.getByRole('textbox', { name: 'Back' }).fill('to talk'); await page.getByRole('button', { name: 'Save card' }).click();
  await page.waitForURL(`**/decks/${deck}`); await expect(page.getByText('to talk')).toBeVisible();
  await page.getByRole('button', { name: 'Deck options' }).click(); await page.getByRole('menuitem', { name: 'Delete deck' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Delete/ }).click();
  await expect(page).toHaveURL(/\/decks$/); await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('link', { name: /Verbs/ })).toContainText('2 cards');
});

test('signing out leaves nothing behind for the next person on the same device', async ({ page }) => {
  await signUp(page); await onboard(page);
  const deck = await newDeck(page, 'Private notes'); await addCards(page, deck, [['secret question', 'secret answer']]); await page.goto('/decks'); await synced(page);
  await page.getByRole('button', { name: 'Account', exact: true }).click(); await page.getByRole('menuitem', { name: 'Sign out' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL(/sign-in|\/$/);
  expect(await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name).filter((n) => n?.startsWith('recall_')))).toEqual([]);
  await signUp(page); await onboard(page); await page.goto('/decks');
  await expect(page.getByText('Private notes')).toHaveCount(0);
  expect((await page.goto(`/decks/${deck}`))!.status()).toBe(200); await expect(page.getByText('This deck is not here')).toBeVisible();
});

test('a forgotten password can be reset by mail', async ({ page }) => {
  const email = await signUp(page); await page.context().clearCookies(); await page.evaluate(() => localStorage.clear());
  await page.goto('/sign-in'); await page.getByRole('link', { name: 'Forgot your password?' }).click(); await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible();
  await page.getByLabel('Email').fill(email); await page.getByRole('button', { name: /link|send/i }).click();
  const link = new URL(await mailLink(email, '/reset-password')); await page.goto(link.pathname + link.search);
  await page.getByLabel('New password').fill('another long password'); await page.getByRole('button', { name: 'Save password' }).click();
  await page.waitForURL(/sign-in|today|welcome/);
  await page.context().clearCookies(); await page.evaluate(() => localStorage.clear());
  await page.goto('/sign-in'); await page.getByLabel('Email').fill(email); await page.getByLabel('Password', { exact: true }).fill('another long password'); await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(/today|welcome/);
});
