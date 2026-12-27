import { expect, test } from '@playwright/test';
import { newDeck, onboard, reviewAll, signUp, upload } from '../lib/app';

const label = (file: string) => (file.endsWith('pptx') ? /Slide \d/ : file.endsWith('pdf') ? /Page \d/ : file.endsWith('jpg') ? /Photo/ : /./);

for (const [file, scanned] of [['cell-biology.pdf', false], ['networks.pptx', false], ['french-revolution.docx', false], ['rivers-scanned.pdf', true], ['economics-notes.jpg', true]] as const) {
  test(`${file} becomes cards, a quiz and a cited summary`, async ({ page }) => {
    test.setTimeout(90_000);
    await signUp(page); await onboard(page); await newDeck(page, 'From file');
    await page.goto('/materials/add'); await upload(page, file);
    if (scanned) {
      // Text read from pictures is checked before anything is made from it.
      await page.getByRole('link', { name: 'Check text' }).click({ timeout: 30_000 }); await page.getByRole('button', { name: 'The text is right' }).click();
    } else await page.getByRole('link', { name: 'Open', exact: true }).click({ timeout: 30_000 });
    await expect(page.getByRole('tab', { name: 'Summary' })).toBeVisible();
    const material = new URL(page.url()).pathname.split('/').pop()!, wait = { timeout: 30_000 };

    await page.goto(`/generate?materials=${material}`); await page.getByRole('button', { name: 'Make flashcards' }).click();
    await page.getByRole('link', { name: 'Check cards' }).first().click(wait);
    await page.getByLabel('Accepted cards go to').selectOption({ label: 'From file' });
    await expect(page.getByTestId('draft').getByRole('button', { name: label(file) })).toBeVisible();
    await page.getByRole('button', { name: /Reject/ }).first().click(); await page.getByRole('button', { name: /Accept all/ }).click(); await page.getByRole('link', { name: 'Study them now' }).click(); expect(await reviewAll(page)).toBeGreaterThan(1);

    await page.goto(`/generate?materials=${material}&kind=quiz`); await page.getByRole('button', { name: 'Make a quiz' }).click();
    await page.locator('main a[href^="/quizzes/"]').first().click(wait); await page.getByRole('button', { name: 'Start quiz' }).click();
    for (let i = 0; i < 60; i++) {
      const typed = page.getByRole('textbox', { name: 'Your answer' });
      if (await typed.isVisible()) await typed.fill('something'); else await page.locator('[data-option] input').first().check();
      await page.getByRole('button', { name: 'Check answer' }).click(); await expect(page.getByTestId('feedback')).toBeVisible();
      const last = page.getByRole('button', { name: 'See results' });
      if (await last.isVisible()) { await last.click(); break; }
      await page.getByRole('button', { name: 'Next question' }).click();
    }
    await expect(page).toHaveURL(/results/); await expect(page.getByText(/\d+ of \d+/).first()).toBeVisible();

    await page.goto(`/materials/${material}?tab=summary`); await page.getByRole('button', { name: 'Make a summary' }).click();
    const cite = page.getByTestId('artifact').getByRole('button', { name: label(file) }).last(); await expect(cite).toBeVisible(wait);
    const name = /(Page|Slide|Section|Photo)( \d+)?/.exec((await cite.textContent())!)![0]; await cite.click();
    const cited = page.locator('[data-passage]').filter({ has: page.locator('mark') });
    await expect(cited).toHaveCount(1); await expect(cited.locator('mark').first()).toBeInViewport(); await expect(cited).toContainText(name);
  });
}

test('an upload that breaks can be tried again, and a damaged file says what is wrong', async ({ page }) => {
  await signUp(page); await onboard(page); await page.goto('/materials/add');
  let calls = 0;
  await page.route('**/api/local-storage/', (r) => (calls++ ? r.continue() : r.abort())); await page.route('**/api/local-storage', (r) => (calls++ ? r.continue() : r.abort()));
  await upload(page, 'photosynthesis.md');
  const row = page.getByTestId('upload').first(); await expect(row).toHaveAttribute('data-stage', 'failed');
  await row.getByRole('button', { name: 'Try again' }).click(); await expect(row).toHaveAttribute('data-stage', 'ready', { timeout: 20_000 });
  await page.getByLabel('Choose files').setInputFiles({ name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nnot really a pdf') });
  const bad = page.getByTestId('upload').filter({ hasText: 'broken.pdf' }); await expect(bad).toHaveAttribute('data-stage', 'failed', { timeout: 20_000 });
  await expect(bad.getByRole('status')).toContainText(/damaged|could not|cannot|open/i);
  await page.getByLabel('Choose files').setInputFiles({ name: 'song.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('ID3') });
  await expect(page.getByTestId('upload').filter({ hasText: 'song.mp3' })).toHaveAttribute('data-stage', 'failed');
});

test('asking a material streams an answer with a source', async ({ page }) => {
  await signUp(page); await onboard(page); await page.goto('/materials/add'); await upload(page, 'cell-biology.pdf');
  await page.getByRole('link', { name: 'Open', exact: true }).click({ timeout: 30_000 }); await page.getByRole('tab', { name: 'Ask' }).click();
  await page.getByLabel('Ask about this material').fill('What is osmosis?'); await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.getByText(/membrane/i).last()).toBeVisible({ timeout: 20_000 }); await page.getByRole('button', { name: /Page 4/ }).last().click();
  await expect(page.locator('mark').first()).toContainText(/osmosis/i);
});
