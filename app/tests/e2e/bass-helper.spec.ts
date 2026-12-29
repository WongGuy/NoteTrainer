import { test, expect, type Page } from '@playwright/test';
import { boxCells } from '../../shared/fretboard';
import { INSTRUMENTS } from '../../shared/instruments';
import { mod12, pitchClass } from '../../shared/theory';
import { enableCustomBoxes, guitar, register, useHelper, userMenu } from './fixtures';

const BASS = INSTRUMENTS.bass;
const box = (page: Page) => page.getByRole('button', { name: /^Practice box/ });
const instrumentSwitch = (page: Page) => page.getByRole('group', { name: 'Instrument', exact: true });
/** A Settings section's title (the quick-nav buttons share its name but don't fold). */
const section = (page: Page, name: string) => page.getByRole('button', { name, exact: true, expanded: true });

test('bass: its own input, board, stats and records; turning guitar off hides the switch', async ({ page }) => {
  test.setTimeout(180_000);
  await register(page);
  await useHelper(page); // guitar's input

  // A new account plays both: the switch is there, and bass has no input yet.
  await page.locator('nav').getByRole('link', { name: 'Fretboard' }).click();
  await instrumentSwitch(page).getByRole('button', { name: 'Bass' }).click();
  await expect(page.getByText('Audio not set up.')).toBeVisible();

  // Bass gets its own input, under its own headings.
  await page.locator('header').getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(section(page, 'Bass Input')).toBeVisible();
  await useHelper(page);
  await expect(section(page, 'Bass Detection')).toBeVisible();
  await expect(page.getByRole('spinbutton', { name: 'Lowest pitch value' })).toHaveValue('35');

  // A four-string board, 12x1 on low E; Custom is frets 5-9.
  await enableCustomBoxes(page);
  await page.locator('nav').getByRole('link', { name: 'Fretboard' }).click();
  await expect(box(page)).toHaveAccessibleName(/^Practice box: frets 0 to 11, strings 4 to 4, 12 notes/);
  await page.getByRole('group', { name: 'Box shape' }).getByRole('button', { name: 'Custom' }).click();
  await expect(box(page)).toHaveAccessibleName(/^Practice box: frets 5 to 9, strings 1 to 4, 12 notes/);
  await expect(page.locator('[data-cell="4:5"]')).toHaveCount(1);
  await expect(page.locator('[data-cell="5:5"]')).toHaveCount(0);

  // A short session of low notes.
  await page.getByRole('button', { name: 'Notes', exact: true }).click();
  await page.getByRole('group', { name: 'Session length in notes' }).getByRole('button', { name: '30' }).click();
  const g = await guitar();
  try {
    await page.getByRole('button', { name: /^Start(?! Audio)\b/ }).click();
    const results = page.locator('.results');
    while (!(await results.isVisible())) {
      const t = await page.locator('.item.current .root').textContent({ timeout: 1000 }).catch(() => null);
      if (!t) continue;
      const pc = pitchClass(t.trim());
      const current = await page.locator('.item.current').elementHandle({ timeout: 1000 }).catch(() => null);
      await g.pluck(boxCells(BASS.defaultBox, BASS.tuning).find((c) => mod12(c.midi) === pc)!.midi);
      if (current) await page.waitForFunction((el) => !el.isConnected || !el.classList.contains('current'), current);
    }
  } finally {
    g.close();
  }
  await expect(page.locator('.results')).toContainText('strings EADG');
  const played = page.locator('.cell .time');
  await expect(played.first()).toHaveText(/^\d+$/);
  const squares = await played.count();
  expect(squares).toBeGreaterThan(5);

  // Guitar's board knows nothing of it, and the switch is locked only during a session.
  await instrumentSwitch(page).getByRole('button', { name: 'Guitar' }).click();
  await expect(box(page)).toHaveAccessibleName(/strings 6 to 6/);
  await expect(page.locator('.time')).toHaveCount(0);

  // Bass's squares come back from the server after a reload.
  await page.reload();
  await instrumentSwitch(page).getByRole('button', { name: 'Bass' }).click();
  await expect(played).toHaveCount(squares);

  // The instrument is the whole app's: other pages are on bass too.
  await page.locator('nav').getByRole('link', { name: 'Intervals' }).click();
  await expect(instrumentSwitch(page).getByRole('button', { name: 'Bass' })).toHaveAttribute('aria-pressed', 'true');

  // Turn guitar off: bass only, no switch anywhere.
  await userMenu(page, 'Account Settings');
  await page.getByRole('group', { name: 'Instruments' }).getByRole('button', { name: 'Guitar' }).click();
  await expect(page.getByRole('group', { name: 'Instruments' }).getByRole('button', { name: 'Bass' })).toBeDisabled();
  await page.locator('nav').getByRole('link', { name: 'Fretboard' }).click();
  await expect(instrumentSwitch(page)).toHaveCount(0);
  await expect(box(page)).toHaveAccessibleName(/strings 1 to 4/);
  await page.locator('header').getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(section(page, 'Input')).toBeVisible();
});
