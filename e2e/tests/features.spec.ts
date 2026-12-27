import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { importCards, localCards, newDeck, offlineReady, onboard, PASSWORD, reviewAll, SAMPLES, signUp, synced, upload } from '../lib/app';

test('cards go in and out as CSV, move in bulk, warn about copies, and keep their pictures offline', async ({ page, context }) => {
  await signUp(page); await onboard(page);
  const from = await newDeck(page, 'Rivers'); await importCards(page, from, [['What is a delta?', 'Land built at a river mouth'], ['What is silt?', 'Fine soil'], ['What is a meander?', 'A bend in a river']]);
  // Importing the same file again adds nothing twice.
  await page.goto(`/decks/${from}/import`); await page.locator('input[type=file]').setInputFiles({ name: 'again.csv', mimeType: 'text/csv', buffer: Buffer.from('Front,Back\nWhat is silt?,Fine soil\n"What is ""load"", in a river?",Material it carries') });
  await page.getByRole('button', { name: 'Add 1 card' }).click(); await page.waitForURL(/\/decks\/[0-9a-f-]+$/);
  const [file] = await Promise.all([page.waitForEvent('download'), (async () => { await page.getByRole('button', { name: 'Deck options' }).click(); await page.getByRole('menuitem', { name: 'Export CSV' }).click(); })()]);
  const csv = readFileSync(await file.path(), 'utf8'); expect(csv).toContain('"What is ""load"", in a river?",Material it carries'); expect(csv.trim().split('\n')).toHaveLength(5);

  const to = await newDeck(page, 'Coasts'); await page.goto(`/decks/${from}`);
  await page.getByRole('checkbox', { name: /delta/ }).check(); await page.getByRole('checkbox', { name: /silt/ }).check();
  await page.getByRole('region', { name: 'Selected cards' }).or(page.getByLabel('Selected cards')).getByRole('button', { name: 'Move' }).click();
  await page.getByRole('dialog').getByLabel('To deck').selectOption({ label: 'Coasts' }); await page.getByRole('button', { name: 'Move cards' }).click(); await expect(page.getByRole('dialog')).toBeHidden();
  await page.goto(`/decks/${to}`); await expect(page.getByRole('checkbox', { name: /^Select card/ })).toHaveCount(2);

  await page.goto(`/decks/${to}/cards/new`); await page.getByRole('textbox', { name: 'Front' }).fill('What is a delta'); await expect(page.getByText(/Similar to a card in this deck/)).toBeVisible();
  await page.getByRole('textbox', { name: 'Front' }).fill('Name this landform'); await page.locator('input[type=file]').first().setInputFiles(resolve(SAMPLES, 'economics-notes.jpg')); await page.getByRole('textbox', { name: 'Back' }).fill('Spit');
  await expect(page.getByRole('button', { name: 'Remove picture from Front' })).toBeVisible(); await page.getByRole('button', { name: 'Add card', exact: true }).click(); await expect(page.getByRole('textbox', { name: 'Front' })).toHaveValue(''); await synced(page);
  await page.goto('/settings/offline'); await page.getByRole('switch', { name: 'Coasts' }).click(); await expect(page.getByRole('switch', { name: 'Coasts' })).toBeChecked(); await page.waitForTimeout(1500);
  await offlineReady(page); await context.setOffline(true); await page.goto(`/review?deck=${to}`);
  await expect(page.locator('[data-testid=slab]:not([inert])')).toBeVisible(); await page.waitForTimeout(500);
  for (let i = 0; i < 3 && !(await page.locator('[data-testid=slab]:not([inert]) img').isVisible()); i++) { await page.keyboard.press('Space'); await expect(page.locator('[data-rating]').first()).toBeEnabled(); await page.keyboard.press('4'); await page.waitForTimeout(400); }
  await expect.poll(() => page.locator('[data-testid=slab]:not([inert]) img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(100);
});

test('missed questions become cards, and a material can be renamed and deleted with everything made from it', async ({ page }) => {
  await signUp(page); await onboard(page, 'Add material');
  await upload(page, 'cell-biology.pdf'); await page.getByRole('link', { name: 'Open', exact: true }).click({ timeout: 30_000 });
  await page.waitForURL(/materials\/[0-9a-f-]{36}/); const id = new URL(page.url()).pathname.split('/').pop()!;
  await page.goto(`/generate?materials=${id}&kind=quiz`); await page.getByRole('button', { name: 'Make a quiz' }).click(); await page.locator('main a[href^="/quizzes/"]').first().click({ timeout: 30_000 }); await page.getByRole('button', { name: 'Start quiz' }).click();
  for (;;) {
    await page.getByRole('button', { name: 'I don’t know' }).click(); await expect(page.getByTestId('feedback')).toBeVisible();
    if (await page.getByRole('button', { name: 'See results' }).isVisible()) { await page.getByRole('button', { name: 'See results' }).click(); break; }
    await page.getByRole('button', { name: 'Next question' }).click();
  }
  await page.getByRole('button', { name: /^Add \d+ cards$/ }).click(); await page.getByRole('link', { name: 'Open deck' }).or(page.getByRole('link', { name: 'Study now' })).first().waitFor();

  await page.goto('/materials'); await page.getByRole('button', { name: /^Options for/ }).first().click(); await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('Cells, week 1'); await page.getByRole('button', { name: 'Save name' }).click(); await expect(page.getByRole('link', { name: /^Cells, week 1/ })).toBeVisible(); await synced(page);
  await page.getByRole('button', { name: 'Options for Cells, week 1' }).click(); await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('radio', { name: /^Delete that too/ }).check(); await page.getByRole('button', { name: 'Delete material' }).click();
  await expect(page.getByRole('heading', { name: 'Start with one file' })).toBeVisible(); await page.goto('/quizzes'); await expect(page.getByRole('heading', { name: 'No quizzes yet' })).toBeVisible();
});

test('every kind of card, courses, pasted text and a cancelled upload', async ({ page, context }) => {
  await context.setExtraHTTPHeaders({ 'X-Forwarded-For': '10.9.0.1' }); // its own sign-up allowance
  await signUp(page); await onboard(page); const deck = await newDeck(page, 'Mixed');
  await page.goto(`/decks/${deck}/cards/new`); const add = async () => { await page.getByRole('button', { name: 'Add card', exact: true }).click(); await expect(page.getByRole('textbox', { name: /Front|Sentence/ })).toHaveValue(''); };
  await page.getByText('Both directions').click(); await page.getByRole('textbox', { name: 'Front' }).fill('la mer'); await page.getByRole('textbox', { name: 'Back' }).fill('the sea'); await add();
  await page.getByText('Fill the gap').click(); await page.getByRole('textbox', { name: 'Sentence' }).fill('The {{c1::heart}} pumps {{c2::blood}}.'); await add(); await synced(page);
  // Two directions and two gaps are four things to remember, but one side a day, because seeing one gives the other away.
  expect((await localCards(page)).flatMap((c) => c.units)).toHaveLength(4); await page.goto('/review'); expect(await reviewAll(page)).toBe(2);

  await page.goto('/materials/add'); await page.getByRole('tab', { name: 'Paste text' }).click(); await page.getByLabel('Title').fill('Tides'); await page.getByLabel('Text', { exact: true }).fill('A tide is the regular rise and fall of the sea. Spring tides are the largest tides, which happen when the sun and moon line up.'); await page.getByRole('button', { name: 'Save text' }).click();
  await page.waitForURL(/materials\/[0-9a-f-]{36}/); await expect(page.getByText(/regular rise and fall/)).toBeVisible({ timeout: 20_000 });
  await page.goto('/materials'); await page.getByRole('button', { name: 'New course' }).click(); await page.getByRole('dialog').getByLabel('Name').fill('Geography 1'); await page.getByRole('dialog').getByRole('button', { name: /Create|Save|Add/ }).click(); await expect(page.getByRole('dialog')).toBeHidden();
  // A new course opens at once, still empty.
  await page.getByRole('group', { name: 'Course' }).getByText('All', { exact: true }).click(); await page.getByRole('button', { name: 'Options for Tides' }).click(); await page.getByRole('menuitem', { name: 'Move to course' }).click(); await page.getByRole('dialog').getByLabel('Course').selectOption({ label: 'Geography 1' }); await page.getByRole('button', { name: 'Move', exact: true }).click(); await expect(page.getByText('Material moved')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Geography 1' }).getByRole('link', { name: /^Tides/ })).toBeVisible();

  await page.route('**/local-storage', () => undefined); // The upload never gets an answer.
  await page.goto('/materials/add'); await upload(page, 'cell-biology.pdf'); await page.getByRole('button', { name: 'Cancel cell-biology.pdf' }).click(); await expect(page.getByTestId('upload')).toHaveCount(0);
  await synced(page); await page.goto('/materials'); await expect(page.getByRole('link', { name: /^Tides/ })).toBeVisible(); await expect(page.getByRole('link', { name: /cell-biology/ })).toHaveCount(0);
});

test('a quiz can be left and resumed, runs against the clock and works offline, and an account can be exported and deleted', async ({ page, context }) => {
  await context.setExtraHTTPHeaders({ 'X-Forwarded-For': '10.9.0.2' });
  const email = await signUp(page); await onboard(page, 'Add material'); await upload(page, 'cell-biology.pdf'); await page.getByRole('link', { name: 'Open', exact: true }).click({ timeout: 30_000 }); await page.waitForURL(/materials\/[0-9a-f-]{36}/);
  await page.goto(`/generate?materials=${new URL(page.url()).pathname.split('/').pop()}&kind=quiz`); await page.getByRole('button', { name: 'Make a quiz' }).click(); await page.locator('main a[href^="/quizzes/"]').first().click({ timeout: 30_000 });
  await page.waitForURL(/quizzes\/[0-9a-f-]{36}/); const quiz = page.url(); await page.getByText(/in total/).first().click(); await page.getByRole('button', { name: 'Start quiz' }).click();
  await expect(page.getByRole('timer')).toHaveText(/\d:\d\d/); await page.getByRole('button', { name: 'I don’t know' }).click(); await expect(page.getByTestId('feedback')).toBeVisible(); await page.getByRole('button', { name: 'Next question' }).click(); await expect(page.getByText(/Question 2 of/)).toBeVisible(); await page.waitForTimeout(300);
  await page.goto('/quizzes'); await offlineReady(page); await synced(page); await context.setOffline(true); await page.goto(quiz); await page.getByRole('button', { name: 'Continue at question 2' }).click(); await expect(page.getByText(/Question 2 of/)).toBeVisible();
  for (;;) { await page.getByRole('button', { name: 'I don’t know' }).click(); const end = page.getByRole('button', { name: 'See results' }); if (await end.isVisible()) { await end.click(); break; } await page.getByRole('button', { name: 'Next question' }).click(); }
  await page.waitForURL(/results/); await context.setOffline(false); await synced(page);

  await page.goto('/settings/data'); const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export as JSON' }).click()]);
  const all = readFileSync(await file.path(), 'utf8'); expect(() => JSON.parse(all) as unknown).not.toThrow(); expect(all).toContain(email); expect(all).toContain('Mitochondria');
  await page.getByRole('button', { name: 'Delete account' }).click(); await page.getByLabel('Your password').fill(PASSWORD); await page.getByRole('button', { name: 'Delete account for good' }).click(); await page.waitForURL((u) => u.pathname === '/');
  expect(await page.evaluate(async () => (await indexedDB.databases()).filter((d) => d.name?.startsWith('recall_')).length)).toBe(0);
  await page.goto('/sign-in'); await page.getByLabel('Email').fill(email); await page.getByLabel('Password', { exact: true }).fill(PASSWORD); await page.getByRole('button', { name: 'Sign in' }).click(); await expect(page.getByText('That email and password do not match.')).toBeVisible();
});
