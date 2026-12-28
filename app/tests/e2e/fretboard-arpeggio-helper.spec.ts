import { test, expect, type Page } from '@playwright/test';
import { DEFAULT_BOX, boxCells } from '../../shared/fretboard';
import { mod12, pitchClass } from '../../shared/theory';
import { enableCustomBoxes, guitar, register, useHelper } from './fixtures';

/** The pitch inside the default box for the note on screen. */
async function target(page: Page) {
  const pc = pitchClass((await page.locator('.item.current .root').textContent())!.trim());
  return { cell: boxCells(DEFAULT_BOX).find((c) => mod12(c.midi) === pc)! };
}

test('playing a C arpeggio (C E G C) starts a fretboard round', async ({ page }) => {
  await register(page);
  await useHelper(page);
  await enableCustomBoxes(page);
  await page.locator('nav').getByRole('link', { name: 'Fretboard' }).click();
  await page.getByRole('group', { name: 'Box shape' }).getByRole('button', { name: 'Custom' }).click();

  await expect(page.locator('.arp-notes > span')).toHaveText(['C', 'E', 'G', 'c']);
  const base = 48; // C3
  const g = await guitar();
  try {
    for (const m of [base, base + 4, base + 7]) await g.pluck(m);
    await expect(page.locator('.arp-notes .done')).toHaveCount(3);
    await expect(page.locator('.item.current .root')).toHaveCount(0);
    await g.pluck(base + 12);
    await expect(page.locator('.item.current .root')).toBeVisible();
    await expect(page.getByRole('timer')).toContainText(/[01]:\d\d/);
    // The arpeggio's notes are not answers.
    await expect(page.locator('.count .ok')).toHaveText('0 ✓');
    await expect(page.locator('.count .no')).toHaveText('0 ✗');

    // Ended with no right notes (none played, or only wrong ones): no results,
    // back to the page as first opened.
    const endSkipsResults = async () => {
      await page.keyboard.press('Space');
      await page.getByRole('button', { name: 'End session' }).click();
      await expect(page.locator('.results')).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^Start(?! Audio)\b/ })).toBeVisible();
      for (const m of [base, base + 4, base + 7, base + 12]) await g.pluck(m);
      await expect(page.locator('.item.current .root')).toBeVisible();
    };
    await endSkipsResults();
    await g.pluck((await target(page)).cell.midi + 1);
    await expect(page.locator('.count .no')).toHaveText('1 ✗');
    await endSkipsResults();
    await g.pluck((await target(page)).cell.midi);
    await expect(page.locator('.count .ok')).toHaveText('1 ✓');

    // After a round, on its results, the arpeggio starts the next one ("Again"),
    // its notes in any order.
    await page.keyboard.press('Space');
    await page.getByRole('button', { name: 'End session' }).click();
    await expect(page.locator('.results').getByText('ended early')).toBeVisible();
    await expect(page.locator('.arp-notes > span')).toHaveText(['C', 'E', 'G', 'c']);
    for (const m of [base + 12, base + 7, base, base + 4]) await g.pluck(m);
    await expect(page.locator('.item.current .root')).toBeVisible();
    await expect(page.getByRole('timer')).toContainText(/[01]:\d\d/);
  } finally {
    g.close();
  }
});

test('on a freshly loaded page, audio waits for Start Audio, then stays on across pages', async ({ page }) => {
  await register(page);
  await useHelper(page);
  // Load the Fretboard page anew: audio stays off until the user starts it.
  await page.goto('/#/fretboard');
  await page.reload();
  const startAudio = page.locator('main').getByRole('button', { name: 'Start Audio' });
  await expect(startAudio).toBeVisible();
  await page.waitForTimeout(500);
  await expect(startAudio).toBeVisible();
  await expect(page.locator('header').getByRole('button', { name: 'Release input device' })).toHaveCount(0);

  await startAudio.click();
  await expect(page.getByRole('button', { name: /^Start(?! Audio)\b/ })).toBeVisible();
  // Other pages and back: still running.
  await page.locator('nav').getByRole('link', { name: 'Chord Tones' }).click();
  await expect(page.getByRole('button', { name: /^Start(?! Audio)\b/ })).toBeVisible();
  await page.locator('nav').getByRole('link', { name: 'Fretboard' }).click();
  await expect(page.getByRole('button', { name: /^Start(?! Audio)\b/ })).toBeVisible();
  await expect(page.locator('.arp-notes > span')).toHaveText(['C', 'E', 'G', 'c']);

  const base = 48; // C3
  const g = await guitar();
  try {
    for (const m of [base, base + 4, base + 7, base + 12]) await g.pluck(m);
    await expect(page.locator('.item.current .root')).toBeVisible();
    await expect(page.getByRole('timer')).toContainText(/[01]:\d\d/);
  } finally {
    g.close();
  }
});
