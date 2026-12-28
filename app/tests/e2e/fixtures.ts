import { expect, type Page } from '@playwright/test';
import { HELPER_PORT } from '../../playwright.config';
import { readAnswers, type AnswerMode } from '../../shared/answers';

// Test-only account for the local dev server (local D1 database only).
export const DEV_USER = { username: 'local_dev', password: 'local-dev-pass' };

/** A unique throwaway account per test. */
export function freshUser() {
  return {
    username: `e2e_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    password: 'e2e-test-pass',
  };
}

export async function register(page: Page) {
  const u = freshUser();
  await page.goto('/');
  await page.locator('header').getByRole('link', { name: 'Sign in', exact: true }).click();
  const form = page.getByRole('form', { name: 'Register' });
  await form.getByLabel('Username').fill(u.username);
  await form.getByLabel('Password', { exact: true }).fill(u.password);
  await form.getByLabel('Verify password').fill(u.password);
  await form.getByRole('button', { name: 'Create account' }).click();
  // Signing in ends by going back to the page it came from: wait for that, or
  // the test's next click can land first and be undone.
  await expect(page).toHaveURL(/#\/fretboard$/);
  return u;
}

/** Signed in: hover the username, then pick from its menu ("User Stats", "Account Settings", "Sign Out"). */
export async function userMenu(page: Page, item: string) {
  await page.locator('header .user').hover();
  await page.locator('header .menu').getByText(item, { exact: true }).click();
}

/** Settings, Practice: turn on the Custom box shape. */
export async function enableCustomBoxes(page: Page) {
  await page.locator('header').getByRole('link', { name: 'Settings', exact: true }).click();
  await page
    .locator('.setting')
    .filter({ has: page.getByRole('heading', { name: 'Enable Custom Fretboard Box' }) })
    .getByRole('button', { name: 'On', exact: true })
    .click();
}

/** On the Stats page: show the chord-tone stats (it opens on the drill last used). */
export async function chordStats(page: Page) {
  await page.getByRole('group', { name: 'Stats for' }).getByRole('button', { name: 'Chord Tones' }).click();
}

/** A tile's value on the Chord Tones, Fretboard or Stats page, by its caption. */
export function tile(page: Page, caption: string) {
  return page
    .locator('.tile')
    .filter({ has: page.locator('.k').getByText(caption, { exact: true }) })
    .locator('.v');
}

/** A stat on the Fretboard round results, by its caption (e.g. "notes/min", "notes"). */
export function stat(page: Page, caption: string) {
  return page
    .locator('.results')
    .locator('.stat, .big-stat')
    .filter({ has: page.locator('.k').getByText(caption, { exact: true }) })
    .locator('.v');
}

/** The right / wrong / outside-the-box counts of the Fretboard round results. */
export async function noteCounts(page: Page) {
  const [right, wrong, outside] = (await stat(page, 'notes').textContent())!.trim().split('/').map(Number);
  return { right, wrong, outside };
}

/**
 * The test's hand on the fake guitar: its own connection to the helper. Every
 * note is played on one string, so each pluck stops the previous note, as when
 * fretting single notes. (Many strings ringing at once is covered by the
 * detector's own tests in crates/dsp/tests.)
 */
export async function guitar() {
  const ws = new WebSocket(`ws://127.0.0.1:${HELPER_PORT}`);
  await new Promise<void>((resolve, reject) => {
    ws.onopen = () => resolve();
    ws.onerror = () => reject(new Error('helper not reachable'));
  });
  // A brisk but human pace (about 3 notes a second). Faster, equally loud
  // re-picks are the detector's hardest case and are measured in its own tests.
  let last = 0;
  return {
    async pluck(midi: number) {
      const wait = last + 300 - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      last = Date.now();
      ws.send(JSON.stringify({ type: 'fake_pluck', midi, amp: 0.3, voice: 0 }));
    },
    close: () => ws.close(),
  };
}

/** Connect the helper's fake device and choose it as the input. */
export async function useHelper(page: Page) {
  await page.locator('header').getByRole('link', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: /ASIO helper/ }).click();
  await page.getByLabel('Helper port').fill(String(HELPER_PORT));
  await page.getByRole('button', { name: /^(Connect|Reconnect)$/ }).click();
  await expect(page.getByText('Connected (fake test device)')).toBeVisible();
  await page.getByRole('button', { name: 'Use this input' }).click();
  await expect(page.locator('header').getByRole('button', { name: 'Release input device' })).toBeVisible();
}

/** The account's guitar answers saved on the server. */
export async function savedAnswers(page: Page, mode: AnswerMode) {
  const res = await page.request.get(`/api/answers?mode=${mode}&instrument=guitar`);
  expect(res.ok()).toBe(true);
  return readAnswers(await res.json(), mode, 'guitar');
}
