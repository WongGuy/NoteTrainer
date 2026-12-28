import { test, expect } from '@playwright/test';
import { chordStats, tile } from './fixtures';

// Chrome's fake microphone plays an A2 pluck every 500 ms (see global-setup.ts).
// No account: this also covers guest mode.
test('guest with the browser microphone: detection, practice, session-only stats', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('header').getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page.getByText('Sign in to save stats')).toBeVisible();

  await page.locator('header').getByRole('link', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Use this input' }).click();
  await expect(page.locator('header').getByRole('button', { name: 'Release input device' })).toBeVisible();

  // Notes are detected in the AudioWorklet, with a sensible detector delay.
  await expect(page.locator('dd').first()).toContainText('A2', { timeout: 10_000 });
  const delay = page.locator('dt', { hasText: 'Detector delay' }).locator('xpath=following-sibling::dd[1]');
  await expect(delay).toContainText(/\d+(\.\d)? ms median/);
  const ms = Number((await delay.textContent())!.match(/([\d.]+) ms/)![1]);
  expect(ms).toBeLessThan(40);

  // The tuner reads the same string.
  await page.locator('header').getByRole('button', { name: 'Tuner' }).click();
  await expect(page.locator('.pitch-name')).toContainText('A', { timeout: 10_000 });
  await expect(page.locator('.pitch-octave')).toHaveText('2');
  await page.locator('header').getByRole('button', { name: 'Tuner' }).click();
  await expect(page.locator('.pitch-name')).toHaveCount(0);

  // Chord tones on A only, root only: every pluck from the microphone is a right answer.
  await page.locator('nav').getByRole('link', { name: 'Chord Tones' }).click();
  await page.getByRole('button', { name: 'Root only' }).click();
  await page.getByRole('button', { name: 'Naturals' }).click();
  for (const r of ['C', 'D', 'E', 'F', 'G', 'B']) await page.locator('.roots').getByText(r, { exact: true }).click();
  await expect(page.locator('.roots .toggle.on')).toHaveText(['A']);
  await page.getByRole('button', { name: /^Start(?! Audio)\b/ }).click();
  await expect(tile(page, 'Correct')).not.toHaveText('0', { timeout: 5000 });
  await expect(tile(page, 'Correct')).not.toHaveText('1', { timeout: 5000 });

  // Kept for this tab only: nothing waits to sync, but Stats shows the session.
  const outbox = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('nt.outbox')));
  expect(outbox).toEqual([]);
  await page.goto('/#/account');
  await expect(page.getByText(/Guest Mode:/)).toBeVisible();
  await chordStats(page);
  const n = (await tile(page, 'Answered').textContent())!.trim();
  expect(Number(n)).toBeGreaterThanOrEqual(2);
  await expect(page.locator('.bars .row').first()).toHaveAttribute('title', new RegExp(`^${n} answered`));

  // A reload keeps them...
  await page.reload();
  await chordStats(page);
  await expect(tile(page, 'Answered')).toHaveText(n);
  // ...a new tab (a new browser session for the page) starts from nothing.
  const fresh = await page.context().newPage();
  await fresh.goto('/#/stats'); // old address of the stats page
  await expect(fresh.getByText(/Guest Mode:/)).toBeVisible();
  await chordStats(fresh);
  await expect(tile(fresh, 'Answered')).toHaveText('0');
  await fresh.close();

  // The sign-in page shows both forms, and the guest stats are still there after.
  await page.locator('header').getByRole('link', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible();
  await page.goto('/#/account');
  await expect(tile(page, 'Answered')).toHaveText(n);
});
