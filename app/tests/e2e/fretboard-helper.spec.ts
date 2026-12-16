import { test, expect, type Page } from '@playwright/test';
import { DEFAULT_BOX, boxCells } from '../../shared/fretboard';
import { mod12, pitchClass } from '../../shared/theory';
import { guitar, register, tile, useHelper } from './fixtures';

/** The pitch inside the default box (frets 5-8, all strings) for the note on screen. */
async function target(page: Page) {
  const root = (await page.locator('.item.current .root').textContent())!.trim();
  const pc = pitchClass(root);
  const cell = boxCells(DEFAULT_BOX).find((c) => mod12(c.midi) === pc)!;
  return { root, pc, cell };
}

const box = (page: Page) => page.getByRole('button', { name: /^Practice box/ });

test('fretboard with the ASIO helper (fake device): box, a timed round, stats, weighted rerun', async ({ page }) => {
  test.setTimeout(180_000);
  await register(page);
  await useHelper(page);

  await page.locator('nav').getByRole('link', { name: 'Fretboard' }).click();
  await expect(page.getByText('Box: frets 5–8 · strings 1–6 · 12 notes')).toBeVisible();

  // The box never grows to hold a pitch twice: four frets across all six strings...
  await box(page).focus();
  await page.keyboard.press('Shift+ArrowRight');
  await expect(page.getByText('Box: frets 5–8 · strings 1–6')).toBeVisible();
  // ...but five on E-A-D-G, and then it can't move up onto the B string.
  await page.keyboard.press('Shift+ArrowUp');
  await page.keyboard.press('Shift+ArrowUp');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(page.getByText('Box: frets 5–9 · strings 3–6')).toBeVisible();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByText('Box: frets 5–9 · strings 3–6')).toBeVisible();
  // Back to the default box.
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.getByText('Box: frets 5–8 · strings 1–6 · 12 notes')).toBeVisible();

  const g = await guitar();
  try {
    await page.getByRole('button', { name: 'Start round' }).click();
    await expect(page.locator('.item.current .root')).toBeVisible();
    await expect(page.getByRole('timer')).toContainText(/[01]:\d\d/);
    await expect(page.getByText('(locked during the round)')).toBeVisible();

    // A right answer lands on its square, which shows notes per minute and accuracy.
    const first = await target(page);
    await g.pluck(first.cell.midi);
    await expect(page.locator('.fb.ok')).toBeVisible();
    const square = page.locator(`[data-cell="${first.cell.string}:${first.cell.fret}"]`);
    await expect(square.locator('.time')).toHaveText(/^\d+$/);
    await expect(square.locator('.err')).toHaveText('100%');

    // The right note outside the box is wrong.
    const next = await target(page);
    const outside = [36, 48, 60, 72, 84]
      .map((o) => o + next.pc)
      .find((m) => m >= 40 && !boxCells(DEFAULT_BOX).some((c) => c.midi === m))!; // on the guitar, not in the box
    await g.pluck(outside);
    await expect(page.locator('.fb.bad')).toContainText('outside the box');

    // Keep answering until time is up.
    const timesUp = page.getByText("Time's up");
    while (!(await timesUp.isVisible())) {
      const t = await page.locator('.item.current .root').textContent({ timeout: 1000 }).catch(() => null);
      if (!t) continue;
      const pc = pitchClass(t.trim());
      await g.pluck(boxCells(DEFAULT_BOX).find((c) => mod12(c.midi) === pc)!.midi);
    }
    const answered = Number((await tile(page, 'Answered').textContent())!.trim());
    expect(answered).toBeGreaterThan(20);
    await expect(tile(page, 'Wrong notes')).toHaveText(/^[1-9]\d*$/);
    await expect(page.getByText(/^Slowest:/)).toBeVisible();

    // Picks after the round don't start another one.
    await g.pluck(first.cell.midi);
    await page.waitForTimeout(400);
    await expect(timesUp).toBeVisible();

    // Go again: a new round with the bag weighted by the stats.
    await page.getByRole('button', { name: 'Go again' }).click();
    await expect(page.locator('.item.current .root')).toBeVisible();
    await page.keyboard.press('Space');
    await expect(page.getByText('Paused')).toBeVisible();

    // End session (above Resume on the pause screen) ends the round early and shows its results.
    const end = page.getByRole('button', { name: 'End session' });
    const resume = page.getByRole('button', { name: /^Resume/ });
    expect((await end.boundingBox())!.y).toBeLessThan((await resume.boundingBox())!.y);
    await end.click();
    await expect(page.getByText('Round ended early')).toBeVisible();
    await expect(page.getByText(/^Played for \d:\d\d$/)).toBeVisible();

    // Endless: no countdown, the clock counts up, and only End session stops it.
    await page.getByRole('button', { name: 'Endless' }).click();
    await expect(page.getByText(/Endless: every note equally often/)).toBeVisible();
    await page.getByRole('button', { name: 'Go again' }).click();
    await expect(page.getByRole('timer', { name: 'Time played in the session' })).toContainText(/0:0\d/);
    for (let i = 0; i < 3; i++) {
      const t = await target(page);
      await g.pluck(t.cell.midi);
      await expect(page.locator('.count .ok')).toHaveText(`${i + 1} ✓`);
    }
    await page.keyboard.press('Space');
    await page.getByRole('button', { name: 'End session' }).click();
    await expect(page.getByText('Session ended')).toBeVisible();
    await expect(tile(page, 'Answered')).toHaveText('3');
    // Back to one-minute rounds for the next run.
    await page.getByRole('button', { name: '1 min' }).click();
  } finally {
    g.close();
  }

  // The squares' stats come back from the server after a reload.
  await page.reload();
  await expect(page.locator('[data-cell] .time').first()).toBeVisible();
  // ...and the Stats page stays about chord tones.
  await page.locator('nav').getByRole('link', { name: 'Stats' }).click();
  await expect(tile(page, 'Answered')).toHaveText('0');
});
