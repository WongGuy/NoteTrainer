import { test, expect, type Page } from '@playwright/test';
import { mod12, pitchClass } from '../../shared/theory';
import { guitar, register, useHelper } from './fixtures';

const LOW_E = 40;

/** The note on screen, and its pitch in the default box: frets 0 to 11 of the low E string. */
async function target(page: Page) {
  const root = (await page.locator('.item.current .root').textContent())!.trim();
  return { root, midi: LOW_E + mod12(pitchClass(root) - 4) };
}

test('auto-pause with the ASIO helper (fake device): answers, wrong notes, pausing and resuming', async ({ page }) => {
  await register(page);
  await useHelper(page);

  // A short auto-pause keeps the test quick (the default is 30 s).
  await page.getByLabel('Pause after').fill('3');
  await page.getByLabel('Pause after').blur();

  const g = await guitar();
  const right = page.locator('.count .ok');
  const wrong = page.locator('.count .no');
  /** Play the note asked, and wait until the lane has moved on to the next. */
  const answer = async (n: number) => {
    const current = await page.locator('.item.current').elementHandle();
    await g.pluck((await target(page)).midi);
    await expect(right).toHaveText(`${n} ✓`);
    await page.waitForFunction((el) => !el!.isConnected || !el!.classList.contains('current'), current);
  };
  try {
    // Live readout shows what is played.
    await g.pluck(45);
    await expect(page.locator('dd').first()).toContainText('A2');

    await page.locator('nav').getByRole('link', { name: 'Fretboard' }).click();
    await page.getByRole('button', { name: 'Endless' }).click();
    await page.getByRole('button', { name: /^Start(?! Audio)\b/ }).click();
    await expect(page.locator('.item.current .root')).toBeVisible();
    for (let i = 1; i <= 5; i++) await answer(i);

    // A wrong note is shown and counted, and the target stays.
    const before = await target(page);
    await g.pluck(before.midi + 1);
    await expect(wrong).toHaveText('1 ✗');
    await expect(page.locator('.fb.bad')).toBeVisible();
    expect(await target(page)).toEqual(before);

    // Three quiet seconds (set above) pause the drill.
    const autoPaused = page.getByRole('heading', { name: 'Auto-Paused' });
    await expect(autoPaused).toBeVisible({ timeout: 6000 });

    // A single pick leaves it paused; C E G C resumes, without counting as answers.
    await g.pluck(40);
    await page.waitForTimeout(300);
    await expect(autoPaused).toBeVisible();
    for (const n of [48, 52, 55]) await g.pluck(n);
    await expect(page.locator('.arp-notes .done')).toHaveCount(3);
    await expect(autoPaused).toBeVisible();
    await g.pluck(60);
    await expect(page.locator('.item.current .root')).toBeVisible();
    await page.waitForTimeout(300);
    await expect(right).toHaveText('5 ✓');
    await expect(wrong).toHaveText('1 ✗');

    // Finish the interrupted note.
    expect(await target(page)).toEqual(before);
    await answer(6);

    // Space pauses and resumes.
    await page.keyboard.press('Space');
    await expect(page.getByText('Paused', { exact: true })).toBeVisible();
    await page.keyboard.press('Space');
    await expect(page.locator('.item.current .root')).toBeVisible();
  } finally {
    g.close();
  }
});
