import { test, expect, type Page } from '@playwright/test';
import { DEFAULT_BOX, boxCells } from '../../shared/fretboard';
import { mod12, pitchClass } from '../../shared/theory';
import { chordStats, enableCustomBoxes, guitar, noteCounts, register, stat, tile, useHelper, userMenu } from './fixtures';

type Guitar = Awaited<ReturnType<typeof guitar>>;

/** The pitch inside the default box (frets 5-8, all strings) for the note on screen. */
async function target(page: Page) {
  const root = (await page.locator('.item.current .root').textContent())!.trim();
  const pc = pitchClass(root);
  const cell = boxCells(DEFAULT_BOX).find((c) => mod12(c.midi) === pc)!;
  return { root, pc, cell };
}

/**
 * Pluck the right note for the note on screen, then wait until the lane has
 * moved on. The lane marks its current note on its next animation frame, a
 * moment after the answer lands, so reading the next note any sooner can see
 * the one just answered.
 */
async function answer(page: Page, g: Guitar, midi: number) {
  // (No current note: the round has just ended, so there is nothing to wait for.)
  const current = await page.locator('.item.current').elementHandle({ timeout: 1000 }).catch(() => null);
  await g.pluck(midi);
  if (current) await page.waitForFunction((el) => !el.isConnected || !el.classList.contains('current'), current);
}

const box = (page: Page) => page.getByRole('button', { name: /^Practice box/ });

test('fretboard with the ASIO helper (fake device): box, a timed round, stats, weighted rerun', async ({ page }) => {
  test.setTimeout(180_000);
  await register(page);
  await useHelper(page);
  await enableCustomBoxes(page);

  await page.locator('nav').getByRole('link', { name: 'Fretboard' }).click();
  // First visit: 12x1 along the low E, which moves but has no handles and doesn't resize.
  const shapes = page.getByRole('group', { name: 'Box shape' });
  await expect(shapes.getByRole('button', { name: '12x1' })).toHaveAttribute('aria-pressed', 'true');
  await expect(box(page)).toHaveAccessibleName(/^Practice box: frets 0 to 11, strings 6 to 6, 12 notes/);
  await expect(page.locator('.box .hit')).toHaveCount(0);
  await box(page).focus();
  await page.keyboard.press('Shift+ArrowRight');
  await expect(box(page)).toHaveAccessibleName(/^Practice box: frets 1 to 12, strings 6 to 6/);
  // 4x3 keeps the corner at the lowest string and fret.
  await shapes.getByRole('button', { name: '4x3' }).click();
  await expect(box(page)).toHaveAccessibleName(/^Practice box: frets 1 to 4, strings 4 to 6/);
  // Custom starts from the full-neck box, with handles.
  await shapes.getByRole('button', { name: 'Custom' }).click();
  await expect(box(page)).toHaveAccessibleName(/^Practice box: frets 5 to 8, strings 1 to 6, 12 notes/);
  await expect(page.locator('.box .hit')).toHaveCount(8);

  // The box never grows to hold a pitch twice: four frets across all six strings...
  await box(page).focus();
  await page.keyboard.press('Shift+ArrowRight');
  await expect(box(page)).toHaveAccessibleName(/^Practice box: frets 5 to 8, strings 1 to 6/);
  // ...but five on E-A-D-G, and then it can't move up onto the B string.
  await page.keyboard.press('Shift+ArrowUp');
  await page.keyboard.press('Shift+ArrowUp');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(box(page)).toHaveAccessibleName(/^Practice box: frets 5 to 9, strings 3 to 6/);
  await page.keyboard.press('ArrowUp');
  await expect(box(page)).toHaveAccessibleName(/^Practice box: frets 5 to 9, strings 3 to 6/);
  // Back to the default box.
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(box(page)).toHaveAccessibleName(/^Practice box: frets 5 to 8, strings 1 to 6, 12 notes/);

  const g = await guitar();
  try {
    await page.getByRole('button', { name: /^Start(?! Audio)\b/ }).click();
    await expect(page.locator('.item.current .root')).toBeVisible();
    await expect(page.getByRole('timer')).toContainText(/[01]:\d\d/);
    await expect(page.locator('select.frets')).toBeDisabled();

    // A right answer lands on its square, which shows notes per minute and accuracy.
    const first = await target(page);
    await answer(page, g, first.cell.midi);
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
    await expect(page.locator('.fb.bad')).toContainText('outside target box');

    // Keep answering until time is up.
    const timesUp = page.locator('.results');
    while (!(await timesUp.isVisible())) {
      const t = await page.locator('.item.current .root').textContent({ timeout: 1000 }).catch(() => null);
      if (!t) continue;
      const pc = pitchClass(t.trim());
      await answer(page, g, boxCells(DEFAULT_BOX).find((c) => mod12(c.midi) === pc)!.midi);
    }
    const counts = await noteCounts(page);
    expect(counts.right).toBeGreaterThan(20);
    expect(counts.outside).toBeGreaterThan(0);
    await expect(stat(page, 'notes/min')).toHaveText(/^\d+$/);
    await expect(stat(page, 'time')).toHaveText('60s');
    await expect(page.getByRole('img', { name: /notes per minute/ })).toBeVisible();

    // Picks after the round don't start another one.
    await g.pluck(first.cell.midi);
    await page.waitForTimeout(400);
    await expect(timesUp).toBeVisible();

    // Go again: a new round with the bag weighted by the stats.
    await page.getByRole('button', { name: /^Again/ }).click();
    await expect(page.locator('.item.current .root')).toBeVisible();
    await answer(page, g, (await target(page)).cell.midi);
    await page.keyboard.press('Space');
    await expect(page.getByText('Paused', { exact: true })).toBeVisible();

    // End session (below Resume on the pause screen) ends the round early and shows its results.
    const end = page.getByRole('button', { name: 'End session' });
    const resume = page.getByRole('button', { name: /^Resume/ });
    expect((await end.boundingBox())!.y).toBeGreaterThan((await resume.boundingBox())!.y);
    await end.click();
    await expect(page.locator('.results').getByText('ended early')).toBeVisible();
    await expect(stat(page, 'time')).toHaveText(/^\d+s$/);

    // Endless: no countdown, the clock counts up, and only End session stops it.
    await page.getByRole('button', { name: 'Endless' }).click();
    await expect(page.getByRole('button', { name: 'Endless' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: /^Again/ }).click();
    await expect(page.getByRole('timer', { name: 'Time played in the session' })).toContainText(/0:0\d/);
    for (let i = 0; i < 3; i++) {
      const t = await target(page);
      await answer(page, g, t.cell.midi);
      await expect(page.locator('.count .ok')).toHaveText(`${i + 1} ✓`);
    }
    await page.keyboard.press('Space');
    await page.getByRole('button', { name: 'End session' }).click();
    await expect(stat(page, 'notes')).toHaveText('3/0/0');
    // The note history is hidden until its toggle is pressed.
    await expect(page.locator('.results .note')).toHaveCount(0);
    await page.getByRole('button', { name: 'Toggle note history' }).click();
    await expect(page.locator('.results .note')).toHaveCount(3);
    // Back to one-minute rounds for the next run.
    await page.getByRole('button', { name: 'Time', exact: true }).click();
    await page.getByRole('group', { name: 'Session length in minutes' }).getByRole('button', { name: '1', exact: true }).click();
  } finally {
    g.close();
  }

  // The squares' stats come back from the server after a reload.
  await page.reload();
  await expect(page.locator('[data-cell] .time').first()).toBeVisible();
  // The Stats page opens on the whole neck, those squares filled...
  await userMenu(page, 'User Stats');
  await expect(page.locator('[data-cell] .time').first()).toBeVisible();
  // ...with the box played charted under it...
  await expect(page.locator('.chart .line .mean-dot').first()).toBeVisible();
  // ...and its chord-tone stats leave fretboard answers out.
  await chordStats(page);
  await expect(tile(page, 'Answered')).toHaveText('0');
});
