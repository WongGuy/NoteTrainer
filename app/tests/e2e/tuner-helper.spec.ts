import { test, expect } from '@playwright/test';
import { guitar, register, useHelper } from './fixtures';

test('tuning never starts, resumes or answers a drill', async ({ page }) => {
  await register(page);
  await useHelper(page);
  await page.locator('nav').getByRole('link', { name: 'Fretboard' }).click();

  const header = page.locator('header');
  const tuner = header.getByRole('button', { name: 'Tuner' });
  const window = page.getByRole('dialog', { name: 'Tuner' });
  const start = page.getByRole('button', { name: /^Start(?! Audio)\b/ });
  const current = page.locator('.item.current .root');
  const paused = page.getByText('Paused', { exact: true });
  const base = 48; // C3
  const g = await guitar();
  const arpeggio = async () => {
    for (const m of [base, base + 4, base + 7, base + 12]) await g.pluck(m);
  };
  try {
    // On the start screen: neither C E G C nor Space starts a session.
    await tuner.click();
    await expect(window).toBeVisible();
    await arpeggio();
    await expect(window.locator('.pitch-name')).toHaveText('C4');
    await page.keyboard.press('Space');
    await page.waitForTimeout(400);
    await expect(start).toBeVisible();
    await expect(window).toBeVisible();

    // Notes played for the tuner don't count toward the arpeggio after it closes.
    await tuner.click();
    await expect(window).toHaveCount(0);
    await expect(page.locator('.arp-notes .done')).toHaveCount(0);
    await arpeggio();
    await expect(current).toBeVisible();

    // Mid-session: opening it pauses; tuning, Space and closing it leave that alone.
    await tuner.click();
    await expect(paused).toBeVisible();
    await arpeggio();
    await page.keyboard.press('Space');
    await page.waitForTimeout(400);
    await expect(paused).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(window).toHaveCount(0);
    await expect(paused).toBeVisible();
    await expect(page.locator('.count .ok')).toHaveText('0 ✓');
    await expect(page.locator('.count .no')).toHaveText('0 ✗');

    // Closed by a click, Space is the drill's again (not the tuner button's).
    await tuner.click();
    await tuner.click();
    await page.keyboard.press('Space');
    await expect(current).toBeVisible();
    await expect(window).toHaveCount(0);

    // The Resume button is a clear choice: it closes the tuner and resumes.
    await tuner.click();
    await expect(paused).toBeVisible();
    await page.getByRole('button', { name: 'Resume' }).click();
    await expect(window).toHaveCount(0);
    await expect(current).toBeVisible();

    // The whole level button releases the device; it then offers to start it again.
    await header.getByRole('button', { name: 'Release input device' }).click();
    await header.getByRole('button', { name: 'Start Audio' }).click();
    await expect(header.getByRole('button', { name: 'Release input device' })).toBeVisible();
    await expect(paused).toBeVisible();
    // After that click, Space resumes; it doesn't press the header's button again.
    await page.keyboard.press('Space');
    await expect(current).toBeVisible();
    await expect(header.getByRole('button', { name: 'Release input device' })).toBeVisible();
  } finally {
    g.close();
  }
});
