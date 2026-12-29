import { test, expect, type Page } from '@playwright/test';
import { pitchAt } from '../../shared/fretboard';
import { mod12, pitchClass } from '../../shared/theory';
import { guitar, noteCounts, register, savedAnswers, useHelper, userMenu } from './fixtures';

/** The note on the hit line: its name and its square. */
async function current(page: Page) {
  const svg = page.locator('.tab svg');
  const name = (await svg.getAttribute('data-note'))!;
  const at = (await svg.getAttribute('data-square'))!;
  const [string, fret] = at.split(':').map(Number);
  return { name, at, string, fret, midi: pitchAt(string, fret) };
}

test('the All box: notes on a string, the very pitch, and answers saved', async ({ page }) => {
  await register(page);
  await useHelper(page);
  await page.locator('nav').getByRole('link', { name: 'Fretboard' }).click();

  const shapes = page.getByRole('group', { name: 'Box shape' });
  const box = page.getByRole('button', { name: /^Practice box/ });
  await shapes.getByRole('button', { name: 'All' }).click();
  await expect(box).toHaveAccessibleName(/^Practice box: frets 0 to 11, strings 1 to 6/);
  // It slides along the neck, and only that.
  await box.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowUp');
  await expect(box).toHaveAccessibleName(/^Practice box: frets 2 to 13, strings 1 to 6/);

  const g = await guitar();
  try {
    await page.getByRole('button', { name: 'Endless' }).click();
    await page.getByRole('button', { name: /^Start(?! Audio)\b/ }).click();
    await expect(page.locator('.tab svg')).toBeVisible();

    // The right note in another octave is wrong, and the miss shows the fret.
    const first = await current(page);
    expect(mod12(first.midi)).toBe(pitchClass(first.name));
    expect(first.fret).toBeGreaterThanOrEqual(2);
    expect(first.fret).toBeLessThanOrEqual(13);
    await g.pluck(first.midi >= 60 ? first.midi - 12 : first.midi + 12, (timeout) =>
      expect(page.locator('.fb.bad')).toContainText('wrong octave', { timeout }),
    );
    await expect(page.locator('.tab .answer')).toHaveAttribute('data-fret', String(first.fret));

    const played: string[] = [];
    for (let i = 0; i < 12; i++) {
      const now = await current(page);
      played.push(now.at);
      await g.pluck(now.midi, (timeout) => expect(page.locator('.count .ok')).toHaveText(`${i + 1} ✓`, { timeout }));
    }
    await page.keyboard.press('Space');
    await page.getByRole('button', { name: 'End session' }).click();
    expect(await noteCounts(page)).toEqual({ right: 12, wrong: 0, outside: 1 });

    // Each answer is saved on the square asked, not another with the same pitch.
    await expect.poll(async () => (await savedAnswers(page, 'fretboard')).length, { timeout: 15_000 }).toBe(12);
    const saved = await savedAnswers(page, 'fretboard');
    expect(saved.map((a) => `${a.string}:${a.fret}`)).toEqual(played);
    expect(saved[0].box).toEqual({ loString: 1, hiString: 6, loFret: 2, hiFret: 13 });
  } finally {
    g.close();
  }

  // The choice is kept, and the stats have their own shape.
  await page.reload();
  await expect(box).toHaveAccessibleName(/^Practice box: frets 2 to 13, strings 1 to 6/);
  await userMenu(page, 'User Stats');
  await expect(shapes.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
});
