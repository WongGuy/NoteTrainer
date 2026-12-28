import { test, expect, type Page } from '@playwright/test';
import { mod12, pitchClass } from '../../shared/theory';
import { guitar, register, savedAnswers, useHelper } from './fixtures';

const API = '**/api/**';
const note = (page: Page) => page.getByText("Can't reach server. Answers saved on this device.");
const username = (page: Page) => page.locator('header .username');
const waiting = (page: Page, user: string) =>
  page.evaluate((k) => (JSON.parse(localStorage.getItem(k) ?? '{"attempts":[]}') as { attempts: unknown[] }).attempts.length, `nt.outbox.${user}`);

/** Pluck the notes asked, on the default box: frets 0 to 11 of the low E string. */
async function play(page: Page, g: Awaited<ReturnType<typeof guitar>>, from: number, to: number) {
  for (let i = from; i <= to; i++) {
    const current = page.locator('.item.current');
    const el = await current.elementHandle();
    const pc = pitchClass((await current.locator('.root').textContent())!.trim());
    await g.pluck(40 + mod12(pc - 4));
    await page.waitForFunction((e) => !e!.isConnected || !e!.classList.contains('current'), el);
  }
}

test('server stops answering mid-session: answers are kept, through a reload, and sent once it is back', async ({ page }) => {
  const { username: user } = await register(page);
  await useHelper(page);
  await page.locator('nav').getByRole('link', { name: 'Fretboard' }).click();
  await page.getByRole('button', { name: 'Endless' }).click();
  const g = await guitar();
  try {
    await page.getByRole('button', { name: /^Start(?! Audio)\b/ }).click();
    await play(page, g, 1, 2);
    await expect.poll(async () => (await savedAnswers(page, 'fretboard')).length, { timeout: 15_000 }).toBe(2);
    await expect(note(page)).toHaveCount(0);

    // As when the database is over its daily limit. The session goes on.
    await page.route(API, (r) => r.fulfill({ status: 500, json: { error: 'Server error' } }));
    await play(page, g, 3, 5);
    await expect(note(page)).toBeVisible({ timeout: 15_000 });
    await play(page, g, 6, 6);
    await expect(page.locator('.item.current')).toBeVisible();

    // A reload can't check who is signed in: still them, not a guest.
    await page.reload();
    await expect(note(page)).toBeVisible();
    await expect(username(page)).toHaveText(user);
    await expect(page.getByText('to save stats')).toHaveCount(0);
    expect(await waiting(page, user)).toBe(4);
    await page.goto('/#/account');
    await expect(page.locator('[role=alert]')).toHaveCount(0); // said once, not by the stats too

    // Back: sent by itself, and the stats load.
    await page.unroute(API);
    await expect(note(page)).toHaveCount(0, { timeout: 30_000 });
    expect(await savedAnswers(page, 'fretboard')).toHaveLength(6);
    expect(await waiting(page, user)).toBe(0);
    await expect(page.getByRole('heading', { name: 'Overall' })).toBeVisible();
  } finally {
    g.close();
  }
});

test('signed out while the server was not answering: a guest again, with the answers kept for the account', async ({ page }) => {
  const { username: user } = await register(page);
  const kept = { segments: [], attempts: [{ id: 'kept-for-later' }] };
  await page.route(API, (r) => r.fulfill({ status: 500, json: {} }));
  await page.reload();
  await expect(username(page)).toHaveText(user);
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [`nt.outbox.${user}`, JSON.stringify(kept)]);

  await page.unroute(API);
  await page.route(API, (r) => r.fulfill({ status: 401, json: { error: 'Not signed in' } }));
  await expect(page.locator('header').getByRole('link', { name: 'Sign in', exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(note(page)).toHaveCount(0);
  expect(await waiting(page, user)).toBe(1);
  // From here a failing check is just a guest's.
  await page.unroute(API);
  await page.route(API, (r) => r.fulfill({ status: 500, json: {} }));
  await page.reload();
  await expect(page.locator('header').getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(note(page)).toHaveCount(0);
});
