import { test, expect } from '@playwright/test';
import { guitar, register, useHelper } from './fixtures';

test('playing a C arpeggio (C E G C) starts a fretboard round', async ({ page }) => {
  await register(page);
  await useHelper(page);
  await page.locator('nav').getByRole('link', { name: 'Fretboard' }).click();

  await expect(page.locator('.arp-notes > span')).toHaveText(['C', 'E', 'G', 'C']);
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

    // Ended with no notes played: no results, back to the page as first opened.
    await page.keyboard.press('Space');
    await page.getByRole('button', { name: 'End session' }).click();
    await expect(page.locator('.results')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Start(?! Audio)\b/ })).toBeVisible();
    for (const m of [base, base + 4, base + 7, base + 12]) await g.pluck(m);
    await expect(page.locator('.item.current .root')).toBeVisible();
    await g.pluck(base + 1);
    await expect(page.locator('.count .ok, .count .no').filter({ hasText: /^1 / })).toHaveCount(1);

    // After a round, on its results, the arpeggio starts the next one ("Again"),
    // its notes in any order.
    await page.keyboard.press('Space');
    await page.getByRole('button', { name: 'End session' }).click();
    await expect(page.locator('.results').getByText('ended early')).toBeVisible();
    await expect(page.locator('.arp-notes > span')).toHaveText(['C', 'E', 'G', 'C']);
    for (const m of [base + 12, base + 7, base, base + 4]) await g.pluck(m);
    await expect(page.locator('.item.current .root')).toBeVisible();
    await expect(page.getByRole('timer')).toContainText(/[01]:\d\d/);
  } finally {
    g.close();
  }
});

test('on a freshly loaded page, the arpeggio starts the round without a click', async ({ page }) => {
  await register(page);
  await useHelper(page);
  // Load the Fretboard page anew: no click or key on it yet.
  await page.goto('/#/fretboard');
  await page.reload();
  await expect(page.getByRole('button', { name: /^Start(?! Audio)\b/ })).toBeVisible();
  await expect(page.locator('.arp-notes > span')).toHaveText(['C', 'E', 'G', 'C']);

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
