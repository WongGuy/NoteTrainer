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

    // After a round, on its results, the arpeggio starts the next one ("Go again").
    await page.keyboard.press('Space');
    await page.getByRole('button', { name: 'End session' }).click();
    await expect(page.getByText('Round ended early')).toBeVisible();
    await expect(page.locator('.arp-notes > span')).toHaveText(['C', 'E', 'G', 'C']);
    for (const m of [base, base + 4, base + 7, base + 12]) await g.pluck(m);
    await expect(page.locator('.item.current .root')).toBeVisible();
    await expect(page.getByRole('timer')).toContainText(/[01]:\d\d/);
  } finally {
    g.close();
  }
});

test('on a freshly loaded page, the first click lets the arpeggio start the round', async ({ page }) => {
  await register(page);
  await useHelper(page);
  // Load the Fretboard page anew: no click or key yet, so audio can't start...
  await page.goto('/#/fretboard');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Start round' })).toBeVisible();
  await expect(page.locator('.arp-notes')).toHaveCount(0);
  // ...until the first click (here, picking a round length).
  await page.getByRole('button', { name: '3 min' }).click();
  await expect(page.locator('.arp-notes > span')).toHaveText(['C', 'E', 'G', 'C']);

  const base = 48; // C3
  const g = await guitar();
  try {
    for (const m of [base, base + 4, base + 7, base + 12]) await g.pluck(m);
    await expect(page.locator('.item.current .root')).toBeVisible();
    await expect(page.getByRole('timer')).toContainText(/[0-3]:\d\d/);
  } finally {
    g.close();
  }
});
