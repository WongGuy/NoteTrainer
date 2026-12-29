import { test, expect, type Page } from '@playwright/test';
import { DEFAULT_FRETBOARD, DEFAULT_SYNCED } from '../../shared/types';

/** The square the fake microphone plays: fret 5 of the low E string, A2. */
const A2 = { loString: 6, hiString: 6, loFret: 5, hiFret: 5 };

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
  // The first note can be one the microphone opened in the middle of, which reads late: wait for the median of a few.
  await expect.poll(async () => Number((await delay.textContent())!.match(/([\d.]+) ms/)![1])).toBeLessThan(40);

  // The tuner reads the same string.
  await page.locator('header').getByRole('button', { name: 'Tuner' }).click();
  await expect(page.locator('.pitch-name')).toContainText('A', { timeout: 10_000 });
  await expect(page.locator('.pitch-octave')).toHaveText('2');
  await page.locator('header').getByRole('button', { name: 'Tuner' }).click();
  await expect(page.locator('.pitch-name')).toHaveCount(0);

  // A box of that one square: every pluck from the microphone is a right answer.
  await page.evaluate((s) => localStorage.setItem('nt.synced', JSON.stringify(s)), {
    ...DEFAULT_SYNCED,
    customBoxes: true,
    fretboard: { ...DEFAULT_FRETBOARD, shape: 'custom', box: A2 },
  });
  await page.goto('/#/fretboard');
  await page.reload();
  await page.locator('main').getByRole('button', { name: 'Start Audio' }).click();
  await page.getByRole('button', { name: /^Start(?! Audio)\b/ }).click();
  const right = page.locator('.count .ok');
  await expect(right).toHaveText(/^\d+ ✓$/);
  await expect(right).not.toHaveText('0 ✓', { timeout: 5000 });
  await expect(right).not.toHaveText('1 ✓', { timeout: 5000 });

  // Kept for this tab only: nothing waits to sync, but Stats shows the session.
  const outbox = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('nt.outbox')));
  expect(outbox).toEqual([]);
  await page.goto('/#/account');
  await expect(page.getByText(/Guest Mode:/)).toBeVisible();
  const played = (p: Page) => p.locator('[data-cell] .time');
  await expect(played(page)).toHaveCount(1);

  // A reload keeps them...
  await page.reload();
  await expect(played(page)).toHaveCount(1);
  // ...a new tab (a new browser session for the page) starts from nothing.
  const fresh = await page.context().newPage();
  await fresh.goto('/#/stats'); // old address of the stats page
  await expect(fresh.getByText(/Guest Mode:/)).toBeVisible();
  await expect(fresh.getByRole('region', { name: 'Fretboard' })).toBeVisible();
  await expect(played(fresh)).toHaveCount(0);
  await fresh.close();

  // The sign-in page shows both forms, and the guest stats are still there after.
  await page.locator('header').getByRole('link', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible();
  await page.goto('/#/account');
  await expect(played(page)).toHaveCount(1);
});
