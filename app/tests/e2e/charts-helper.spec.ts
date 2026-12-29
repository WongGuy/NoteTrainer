import { test, expect, type Page } from '@playwright/test';
import { targetPc } from '../../shared/theory';
import { guitar, noteCounts, register, stat, useHelper } from './fixtures';

/** Two made-up songs as a forum post holds them: links, in the older plain form. */
const song = (title: string, chords: string) =>
  `<a href="irealbook://${encodeURIComponent(`${title}=Doe Jane=Swing=C=n=${chords}`)}">${title}</a>`;
const POST = `<p>Here you go: ${song('Test Blues', '[*AT44C7/E   |F#h7 B7b9 ][*BE-^7   | x  Z')} and ${song('Test Vamp', '{D-7   |G7   }')}</p>`;

/** Paste as copied from a page: the links are only in the HTML. */
async function paste(page: Page, html: string, text = html.replace(/<[^>]*>/g, '')) {
  await page.getByRole('textbox', { name: 'Paste iReal Pro chart' }).evaluate(
    (el, [html, text]) => {
      const data = new DataTransfer();
      data.setData('text/html', html);
      data.setData('text/plain', text);
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    },
    [html, text],
  );
}

async function target(page: Page) {
  const now = page.locator('.item.current');
  const root = (await now.locator('.root').evaluate((el) => el.firstChild!.textContent!)).trim();
  const quality = (await now.locator('.quality').textContent())!;
  const tone = (await now.locator('.now').evaluate((el) => el.firstChild!.textContent!)).trim();
  return { chord: root + quality, tone, pc: targetPc(root, tone) };
}

test('a chart with the ASIO helper (fake device): paste, play in order, results, delete', async ({ page }) => {
  await register(page);
  await useHelper(page);
  await page.locator('nav').getByRole('link', { name: 'Chart' }).click();
  await expect(page.getByRole('button', { name: /^Start/ })).toHaveCount(0); // nothing to play yet

  await paste(page, '<p>no links</p>');
  await expect(page.getByRole('alert')).toHaveText('No iReal Pro chart found.');
  await paste(page, POST);
  await expect(page.getByRole('alert')).toHaveCount(0);
  const songs = page.getByRole('combobox', { name: 'Chart' });
  await expect(songs.locator('option')).toHaveText(['Test Blues', 'Test Vamp']);
  await expect(page.locator('.sheet .chord')).toHaveText(['C7/E', 'F#m7b5', 'B7b9', 'Em(maj7)', '%']);
  // The same charts again are not added twice.
  await paste(page, POST);
  await expect(songs.locator('option')).toHaveCount(2);

  // Only 3 and 7.
  const tones = page.getByRole('group', { name: 'Tones' });
  for (const t of ['1', '5']) await tones.getByRole('button', { name: t, exact: true }).click();
  await page.getByRole('button', { name: 'Endless' }).click();

  const g = await guitar();
  try {
    await page.getByRole('button', { name: /^Start/ }).click();
    const asked: string[] = [];
    // Once through, and on to the top again: the last chord, held for two bars, is asked once.
    for (let i = 0; i < 9; i++) {
      const t = await target(page);
      asked.push(`${t.chord} ${t.tone}`);
      await expect(page.locator('.sheet .chord.lit')).toContainText(t.chord);
      if (i === 3) {
        await g.pluck(48 + ((t.pc + 1) % 12));
        await expect(page.locator('.fb.bad')).toBeVisible();
        await expect(page.locator('.now .answer')).toHaveText('E'); // the 7th of F#m7b5
        expect(await target(page)).toEqual(t);
      }
      await g.pluck(48 + t.pc);
      await expect(page.locator('.count .ok')).toHaveText(`${i + 1} ✓`);
    }
    expect(asked).toEqual(['C7 3', 'C7 b7', 'F#m7b5 b3', 'F#m7b5 b7', 'B7b9 3', 'B7b9 b7', 'Em(maj7) b3', 'Em(maj7) 7', 'C7 3']);
    await expect(songs).toHaveCount(0); // no changing it mid-session

    await page.keyboard.press('Space');
    await page.getByRole('button', { name: 'End session' }).click();
    await expect(stat(page, 'notes')).toHaveText('9/1');
    expect(await noteCounts(page)).toMatchObject({ right: 9, wrong: 1 });
    // How each chord went, on the sheet; the second chord is the one missed.
    await expect(page.locator('.sheet .mark')).toHaveText([/^\d\.\ds$/, /^\d\.\ds1✗$/, /^\d\.\ds$/, /^\d\.\ds$/]);

    // One loop of section B: its chord's 3 and 7, and the session ends by itself.
    await page.getByRole('group', { name: 'Bars' }).getByRole('button', { name: 'B', exact: true }).click();
    await page.getByRole('button', { name: 'Loops' }).click();
    await page.getByRole('button', { name: /^Again/ }).click();
    for (const tone of ['b3', '7']) {
      const t = await target(page);
      expect(t).toMatchObject({ chord: 'Em(maj7)', tone });
      await g.pluck(48 + t.pc);
      await page.waitForTimeout(300);
    }
    await expect(stat(page, 'notes')).toHaveText('2/0');
    await expect(page.getByText('section B')).toBeVisible();
  } finally {
    g.close();
  }

  // Charts stay on this computer; the answers go to the account.
  await page.reload();
  await expect(songs.locator('option')).toHaveCount(2);
  await page.getByRole('button', { name: 'Delete Chart' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(songs.locator('option')).toHaveText(['Test Vamp']);
});

test('writing a chart with the palette: chords, repeats, undo, save, edit, pick bars', async ({ page }) => {
  await page.goto('/#/chart');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const pick = (group: string, name: string) => page.getByRole('group', { name: group, exact: true }).getByRole('button', { name, exact: true }).click();
  const bars = page.locator('.sheet .chords');
  const bar = (n: number) => page.getByRole('button', { name: new RegExp(`^Bar ${n}:`) });

  await button('New Chart').click();
  await expect(bars).toHaveCount(8);
  await expect(button('Save Chart')).toBeDisabled();
  await page.getByRole('textbox', { name: 'Title' }).fill('Turtle Blues');
  await pick('Root', 'C');
  await pick('Quality', 'm7');
  await button('Next Bar').click();
  await pick('Root', 'F');
  await pick('Quality', '7');
  await button('Add Chord').click();
  await pick('Root', 'Bb');
  await pick('Quality', '7');
  await button('Bass Note').click();
  await pick('Bass Note', 'D');
  await expect(bar(2)).toHaveAccessibleName('Bar 2: F7 Bb7/D');
  await button('Next Bar').click();
  await pick('Root', 'Eb');
  await button('Next Bar').click();
  await button('Repeat bar').click();
  await expect(bar(4)).toHaveText('%');

  // A repeat sign follows the bar it repeats.
  await bar(3).click();
  await pick('Quality', 'maj7');
  await expect(bar(4)).toHaveAccessibleName('Bar 4: Ebmaj7');
  await button('Delete Bar').click();
  await expect(bars).toHaveCount(7);
  await button('Undo').click();
  await expect(bar(3)).toHaveAccessibleName('Bar 3: Ebmaj7');

  // The draft is still there after a look at another page.
  await page.locator('nav').getByRole('link', { name: 'Fretboard' }).click();
  await page.locator('nav').getByRole('link', { name: 'Chart' }).click();
  await bar(3).click();
  await pick('Section', 'B');
  await button('Save Chart').click();

  // Blank bars at the end are gone.
  await expect(bars).toHaveCount(4);
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Chart' })).toHaveValue(/./);
  await expect(bars).toHaveText(['Cm7', 'F7Bb7/D', 'Ebmaj7', '%']);

  // Drag over two bars, then pick a section, then drop a bar by clicking it again.
  const picked = page.getByRole('group', { name: 'Bars' }).locator('[aria-pressed=true]');
  await expect(picked).toHaveText('All');
  await bar(2).hover();
  await page.mouse.down();
  await bar(3).hover();
  await page.mouse.up();
  await expect(picked).toHaveText('2-3');
  await pick('Bars', 'B');
  await expect(page.locator('.sheet .out')).toHaveCount(2);
  await bar(1).click();
  await expect(picked).toHaveText('1');
  await bar(1).click();
  await expect(picked).toHaveText('All');

  // Cancel asks first when something changed, and leaves the chart as it was.
  await button('Edit Chart').click();
  await pick('Root', 'D');
  await button('Cancel').click();
  await button('Discard Changes').click();
  await expect(bars.first()).toHaveText('Cm7');
});
