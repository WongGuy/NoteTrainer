import { test, expect, type Page } from '@playwright/test';
import { targetPc } from '../../shared/theory';
import { chordStats, guitar, register, tile, useHelper, userMenu } from './fixtures';

async function currentTarget(page: Page) {
  const root = (await page.locator('.item.current .root').textContent())!.trim();
  const now = page.locator('.item.current .tones .now');
  const tone = (await now.count()) ? (await now.textContent())!.trim() : '1';
  return { root, tone, pc: targetPc(root, tone) };
}

test('chord tones with the ASIO helper (fake device): answers, wrong notes, auto-pause, stats', async ({ page }) => {
  await register(page);

  // Connect the helper and choose its input.
  await useHelper(page);
  await expect(page.locator('header').getByRole('button', { name: 'Release input device' })).toBeVisible();

  // A short auto-pause keeps the test quick (the default is 30 s).
  await page.getByLabel('Pause after').fill('3');
  await page.getByLabel('Pause after').blur();

  const g = await guitar();
  try {
    // Live readout shows what is played.
    await g.pluck(45);
    await expect(page.locator('dd').first()).toContainText('A2');

    // Drill: natural roots, triad tones.
    await page.locator('nav').getByRole('link', { name: 'Chord Tones' }).click();
    await page.getByRole('button', { name: 'Naturals' }).click();
    await page.getByRole('button', { name: 'Triad', exact: true }).click();
    await page.getByRole('button', { name: /^Start(?! Audio)\b/ }).click();
    await expect(page.locator('.item.current .root')).toBeVisible();

    // Answer nine tones correctly, in order.
    for (let i = 1; i <= 9; i++) {
      const t = await currentTarget(page);
      await g.pluck(48 + t.pc); // C3..B3: any octave counts
      await expect(tile(page, 'Correct')).toHaveText(String(i));
      await expect(page.locator('.fb.ok')).toBeVisible();
    }

    // A wrong note is shown and counted, and the target stays.
    const before = await currentTarget(page);
    await g.pluck(48 + ((before.pc + 1) % 12));
    await expect(tile(page, 'Wrong')).toHaveText('1');
    await expect(page.locator('.fb.bad')).toBeVisible();
    expect(await currentTarget(page)).toEqual(before);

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
    await expect(tile(page, 'Correct')).toHaveText('9');
    await expect(tile(page, 'Wrong')).toHaveText('1');

    // Finish the interrupted tone.
    const t = await currentTarget(page);
    await g.pluck(48 + t.pc);
    await expect(tile(page, 'Correct')).toHaveText('10');

    // Space pauses and resumes.
    await page.keyboard.press('Space');
    await expect(page.getByText('Paused', { exact: true })).toBeVisible();
    await page.keyboard.press('Space');
    await expect(page.locator('.item.current .root')).toBeVisible();

    // End session goes back to the start screen, its numbers still up; the next one starts from 0.
    await page.keyboard.press('Space');
    await page.getByRole('button', { name: 'End session' }).click();
    const start = page.getByRole('button', { name: /^Start(?! Audio)\b/ });
    await expect(start).toBeVisible();
    await expect(tile(page, 'Correct')).toHaveText('10');
    await start.click();
    await expect(page.locator('.item.current .root')).toBeVisible();
    await expect(tile(page, 'Correct')).toHaveText('0');
  } finally {
    g.close();
  }

  // Stats include this session (synced to the server first).
  await userMenu(page, 'User Stats');
  await chordStats(page);
  await expect(tile(page, 'Answered')).toHaveText('10');
  await expect(tile(page, 'Wrong notes')).toHaveText('1');
  await expect(tile(page, 'Timeouts (auto-pauses)')).toHaveText('1');
  await expect(page.getByRole('img', { name: /Median answer time per day/ })).toBeVisible();
  await expect(page.locator('.bars .row')).toHaveCount(3); // 1, 3, 5
});

test('playing a C arpeggio (C E G C) starts the drill', async ({ page }) => {
  await register(page);
  await useHelper(page);
  await page.locator('nav').getByRole('link', { name: 'Chord Tones' }).click();

  await expect(page.locator('.arp-notes > span')).toHaveText(['C', 'E', 'G', 'c']);
  const base = 48; // C3
  const g = await guitar();
  try {
    // A note outside the arpeggio starts it over; then the whole thing.
    for (const m of [base, base + 4, base + 6]) await g.pluck(m);
    await expect(page.locator('.arp-notes .done')).toHaveCount(0);
    for (const m of [base, base + 4, base + 7]) await g.pluck(m);
    await expect(page.locator('.arp-notes .done')).toHaveCount(3);
    await expect(page.locator('.item.current .root')).toHaveCount(0);
    await g.pluck(base + 12);
    await expect(page.locator('.item.current .root')).toBeVisible();
    // The arpeggio's notes are not answers.
    await expect(tile(page, 'Correct')).toHaveText('0');
    await expect(tile(page, 'Wrong')).toHaveText('0');
  } finally {
    g.close();
  }
});
