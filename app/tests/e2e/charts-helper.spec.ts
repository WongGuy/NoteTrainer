import { test, expect, type Page } from '@playwright/test';
import { chordShape } from '../../shared/chordShapes';
import { targetPc } from '../../shared/theory';
import type { AttemptRecord } from '../../shared/types';
import { guitar, noteCounts, register, ringing, stat, typed, useHelper } from './fixtures';

/** Two made-up songs as a forum post holds them: links, in the older plain form. */
const song = (title: string, chords: string) =>
  `<a href="irealbook://${encodeURIComponent(`${title}=Doe Jane=Swing=C=n=${chords}`)}">${title}</a>`;
const POST = `<p>Here you go: ${song('Test Blues', '[*AT44C7/E   |F#h7 B7b9 ][*BE-^7   | x  Z')} and ${song('Test Vamp', '{D-7   |G7   }')}</p>`;

/** Paste as copied from a page: the links are only in the HTML. */
async function paste(page: Page, html: string, text = html.replace(/<[^>]*>/g, '')) {
  // With charts here already, the box is behind the +.
  const add = page.getByRole('button', { name: 'Add Chart' });
  if ((await add.isVisible()) && (await add.getAttribute('aria-expanded')) === 'false') await add.click();
  await page.getByRole('textbox', { name: 'Paste iReal (irealb://...)' }).evaluate(
    (el, [html, text]) => {
      const data = new DataTransfer();
      data.setData('text/html', html);
      data.setData('text/plain', text);
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    },
    [html, text],
  );
}

const songs = (page: Page) => page.getByRole('combobox', { name: 'Chart' });

/** The charts to pick from, or those that match a search. */
async function listed(page: Page, search?: string) {
  await songs(page).focus();
  if (search) await songs(page).fill(search);
  const found = await page.getByRole('option').locator('visible=true').evaluateAll((els) => els.map((el) => el.firstChild!.textContent!.trim()));
  await page.keyboard.press('Escape');
  return found;
}

async function target(page: Page) {
  const now = page.locator('.item.current');
  const root = (await now.locator('.root').evaluate((el) => el.firstChild!.textContent!)).trim();
  const quality = (await now.locator('.quality').textContent())!;
  const tone = (await now.locator('.now').evaluate((el) => el.firstChild!.textContent!)).trim();
  return { chord: root + quality, tone, pc: targetPc(typed(root), typed(tone)) };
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
  expect(await listed(page)).toEqual(['Test Blues', 'Test Vamp']);
  await expect(page.locator('.sheet .chord')).toHaveText(['C7/E', 'F♯min7♭5', 'B7♭9', 'Emin(Maj7)', '%']);
  // The + opens ready to paste, and closes on Escape, a click elsewhere, and once charts are added.
  const add = page.getByRole('button', { name: 'Add Chart' });
  const box = page.getByRole('textbox', { name: 'Paste iReal (irealb://...)' });
  await expect(box).toHaveCount(0);
  // Under the mouse it opens without taking the keys, and closes behind it.
  await add.hover();
  await expect(box).toBeVisible();
  await expect(box).not.toBeFocused();
  await page.mouse.move(5, 5);
  await expect(box).toHaveCount(0);
  await add.click();
  await expect(box).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(box).toHaveCount(0);
  await add.click();
  await page.getByText('Tones', { exact: true }).click();
  await expect(box).toHaveCount(0);
  await paste(page, '<p>no links</p>');
  await expect(page.getByRole('alert')).toHaveText('No iReal Pro chart found.');
  // The same charts again are not added twice.
  await paste(page, POST);
  await expect(box).toHaveCount(0);
  expect(await listed(page)).toHaveLength(2);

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
    expect(asked).toEqual(['C7 3', 'C7 ♭7', 'F♯min7♭5 ♭3', 'F♯min7♭5 ♭7', 'B7♭9 3', 'B7♭9 ♭7', 'Emin(Maj7) ♭3', 'Emin(Maj7) 7', 'C7 3']);
    await expect(songs(page)).toHaveCount(0); // no changing it mid-session

    await page.keyboard.press('Space');
    await page.getByRole('button', { name: 'End session' }).click();
    await expect(stat(page, 'notes')).toHaveText('9/1');
    expect(await noteCounts(page)).toMatchObject({ right: 9, wrong: 1 });
    // How each chord went, on the sheet; the second chord is the one missed.
    await expect(page.locator('.sheet .mark')).toHaveText([/^\d\.\ds$/, /^\d\.\ds1✗$/, /^\d\.\ds$/, /^\d\.\ds$/]);

    // Moved from C to D, the chords asked move with it.
    await page.getByRole('button', { name: 'Key: C' }).click();
    await page.getByRole('group', { name: 'Key' }).getByRole('button', { name: 'D', exact: true }).click();
    // One loop of section B: its chord's 3 and 7, and the session ends by itself.
    await page.getByRole('group', { name: 'Bars' }).getByRole('button', { name: 'B', exact: true }).click();
    await page.getByRole('button', { name: 'Loops' }).click();
    await page.getByRole('button', { name: /^Again/ }).click();
    for (const tone of ['♭3', '7']) {
      const t = await target(page);
      expect(t).toMatchObject({ chord: 'F♯min(Maj7)', tone });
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
  await expect(songs(page)).toHaveValue('Test Blues');
  expect(await listed(page)).toHaveLength(2);
  // The trash can opens under the mouse and closes behind it, unless it is asking.
  const trash = page.getByRole('button', { name: 'Trash' });
  const remove = page.getByRole('button', { name: 'Delete Chart' });
  await trash.hover();
  await expect(page.getByRole('button', { name: 'Delete Playlist' })).toHaveCount(0);
  await remove.hover();
  await page.waitForTimeout(300);
  await expect(remove).toBeVisible();
  await page.mouse.move(5, 5);
  await expect(remove).toHaveCount(0);
  await trash.hover();
  await remove.click();
  await page.mouse.move(5, 5);
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(songs(page)).toHaveValue('Test Blues');
  // A double click doesn't delete.
  await page.mouse.move(5, 5);
  await trash.hover();
  await remove.dblclick();
  await expect(songs(page)).toHaveValue('Test Blues');
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(songs(page)).toHaveValue('Test Vamp');
  expect(await listed(page)).toEqual(['Test Vamp']);
});

test('chords of a chart, in any shape: picked, strummed, shown when stuck, saved', async ({ page }) => {
  await register(page);
  await useHelper(page);
  await page.locator('nav').getByRole('link', { name: 'Chart' }).click();
  await paste(page, POST);
  await expect(songs(page)).toHaveValue('Test Blues');
  await page.getByRole('group', { name: 'Ask for' }).getByRole('button', { name: 'Chords' }).click();
  await expect(page.getByRole('group', { name: 'Tones' })).toHaveCount(0); // whole chords are asked
  await page.getByRole('button', { name: 'Loops' }).click();

  const now = page.locator('.chord.current');
  const name = async (is: string) => expect((await now.locator('.name').textContent())!.trim()).toBe(is);
  /** The notes on the neck, or only those played. */
  const drawn = (which = '') => now.locator(`svg [data-string]${which}`);
  const right = (n: number, timeout?: number) => expect(page.locator('.count .ok')).toHaveText(`${n} ✓`, { timeout });
  const wrong = (n: number, timeout?: number) => expect(page.locator('.count .no')).toHaveText(`${n} ✗`, { timeout });
  const notes = (...at: [string: number, midi: number][]) => at.map(([string, midi]) => ({ string, midi }));

  /** What the server took in. */
  const answers: AttemptRecord[] = [];
  page.on('response', async (res) => {
    if (!res.url().endsWith('/api/sync')) return;
    expect(res.ok()).toBe(true);
    answers.push(...(res.request().postDataJSON() as { attempts: AttemptRecord[] }).attempts);
  });
  const r = await ringing();
  try {
    await page.getByRole('button', { name: /^Start/ }).click();
    await expect(page.locator('.lane .chord')).toHaveCount(3);
    await name('C7/E');
    await expect(drawn()).toHaveCount(0); // nothing says which shape
    // C7 as x x 10 12 11 12: only what was played shows.
    const high = notes([4, 60], [3, 67], [2, 70], [1, 76]);
    for (const [i, n] of high.slice(0, 3).entries()) {
      await r.pluck(n, (t) => right(i + 1, t));
      if (i < 2) await expect(drawn('.done')).toHaveCount(i + 1);
    }
    await r.pluck(high[2], async () => {}); // again: goes by
    await r.pluck(high[3], (t) => right(4, t));
    await expect(page.locator('.sheet .chord.lit')).toContainText('F♯min7♭5');

    // F#m7b5 strummed as x 9 10 9 10 x.
    await name('F♯min7♭5');
    await r.strum(notes([5, 54], [4, 60], [3, 64], [2, 69]), (t) => right(8, t));

    // B7b9: two mistakes, and a shape shows. Playing that one goes on.
    await name('B7♭9');
    await wrong(0);
    await r.pluck({ string: 2, midi: 72 }, (t) => right(9, t));
    await r.pluck({ string: 1, midi: 77 }, (t) => wrong(1, t));
    await r.pluck({ string: 1, midi: 79 }, (t) => wrong(2, t));
    const shape = chordShape((await now.locator('svg').getAttribute('data-shape'))!)!;
    await expect(drawn()).toHaveCount(shape.notes.length);
    const [string, fret] = (await now.locator('svg').getAttribute('data-root'))!.split(':').map(Number);
    const open = [64, 59, 55, 50, 45, 40];
    const left = shape.notes.map((n) => ({ string: n.string, midi: open[n.string - 1] + fret + n.at })).filter((n) => n.midi !== 72);
    expect([string, left.length]).toEqual([shape.rootString, shape.notes.length - 1]);
    for (const [i, n] of left.entries()) await r.pluck(n, (t) => right(10 + i, t));

    // Em(maj7) as x 7 9 8 8 x, the last: the session ends by itself.
    await name('Emin(Maj7)');
    const last = notes([5, 52], [4, 59], [3, 63], [2, 67]);
    const before = 9 + left.length;
    for (const [i, n] of last.entries()) {
      await r.pluck(n, (t) => (i === 3 ? expect(page.locator('.results')).toBeVisible({ timeout: t }) : right(before + i + 1, t)));
    }
    await expect(stat(page, 'notes')).toHaveText(`${before + 4}/2`);
    await expect(page.locator('.sheet .mark')).toHaveCount(4);

    await expect.poll(() => answers.length, { timeout: 15_000 }).toBe(4);
    expect(answers.map((a) => a.root)).toEqual(['C', 'F#', 'B', 'E']);
    expect(answers.map((a) => a.shown)).toEqual([false, false, true, false]);
    expect(answers[0].shape).toBe('basic 7 x-x-10-12-11-12');
    expect(answers[1].shape).toBe('basic m7b5 x-3-4-3-4-x');
    expect(new Set(answers[1].picks!.map(([, ms]) => ms)).size).toBe(1); // strummed
  } finally {
    r.close();
  }
});

test('custom bars: handles on the sheet, dragged and kept', async ({ page }) => {
  await page.goto('/#/chart');
  const chords = Array.from({ length: 12 }, (_, i) => `${'CDEFGAB'[i % 7]}7   |`).join('');
  await paste(page, song('Long Song', `[*A${chords.slice(0, 48)}][*B${chords.slice(48)}Z`));
  const bars = page.getByRole('group', { name: 'Bars' });
  const pick = (name: string) => bars.getByRole('button', { name, exact: true });
  const first = page.getByRole('slider', { name: 'First bar' });
  const last = page.getByRole('slider', { name: 'Last bar' });
  const picked = async (from: number, to: number) => {
    await expect(first).toHaveAttribute('aria-valuenow', `${from}`);
    await expect(last).toHaveAttribute('aria-valuenow', `${to}`);
    await expect(page.locator('.sheet li:not(.out)')).toHaveCount(to - from + 1);
    await expect(page.locator('.sheet li.in')).toHaveCount(to - from + 1);
  };
  /** Drag a handle to an edge of a bar, let go a little off it. */
  const drag = async (handle: typeof first, bar: number, side: 'left' | 'right') => {
    await handle.hover();
    await page.mouse.down();
    const b = (await page.locator('[data-bar]').nth(bar - 1).boundingBox())!;
    await page.mouse.move(side === 'left' ? b.x + 15 : b.x + b.width - 15, b.y + b.height / 2, { steps: 5 });
    await page.mouse.up();
  };

  await expect(first).toHaveCount(0);
  await pick('Custom').click();
  await expect(pick('Custom')).toHaveAttribute('aria-pressed', 'true');
  await expect(pick('All')).toHaveAttribute('aria-pressed', 'false');
  await picked(1, 12);
  await drag(first, 3, 'left');
  await picked(3, 12);
  await drag(last, 6, 'right'); // another row
  await picked(3, 6);
  await drag(first, 10, 'left'); // no further than the other
  await picked(6, 6);
  await first.press('ArrowLeft');
  await picked(5, 6);
  await page.reload();
  await picked(5, 6);

  // A section has them too; moving one makes it Custom. Custom stays so on a section's very bars.
  await pick('B').click();
  await expect(pick('B')).toHaveAttribute('aria-pressed', 'true');
  await expect(pick('Custom')).toHaveAttribute('aria-pressed', 'false');
  await picked(9, 12);
  await drag(last, 11, 'right');
  await picked(9, 11);
  await expect(pick('Custom')).toHaveAttribute('aria-pressed', 'true');
  await expect(pick('B')).toHaveAttribute('aria-pressed', 'false');
  await pick('B').click();
  await pick('Custom').click();
  await expect(pick('B')).toHaveAttribute('aria-pressed', 'false');
  await picked(9, 12);
  await pick('All').click();
  await expect(last).toHaveCount(0);
});

test('playlists: kept apart, searched, a song in two of them, deleted whole', async ({ page }) => {
  await page.goto('/#/chart');
  const list = (name: string, ...titles: string[]) =>
    `irealbook://${encodeURIComponent([...titles.map((t) => `${t}=Doe Jane=Swing=C=n=C7   |F7   Z`), name].join('='))}`;
  const lists = page.getByRole('combobox', { name: 'Playlist' });
  const button = (name: string) => page.getByRole('button', { name, exact: true });

  await paste(page, POST);
  await expect(songs(page)).toBeVisible();
  await expect(lists).toHaveCount(0); // none yet
  await paste(page, '', list('Swing Set', "Don't Wait", 'Shared Song', 'Café Waltz'));
  await expect(lists.locator('option')).toHaveText(['All Charts', 'Swing Set']);
  await paste(page, '', list('Pop Set', 'Shared Song', 'Pop Song'));

  // The playlist just pasted is the one shown.
  await expect(lists).toHaveValue('Pop Set');
  await expect(songs(page)).toHaveValue('Shared Song');
  expect(await listed(page)).toEqual(['Pop Song', 'Shared Song']);
  // The chart in use stays when it is in the other playlist too.
  await lists.selectOption('Swing Set');
  await expect(songs(page)).toHaveValue('Shared Song');
  expect(await listed(page)).toEqual(['Café Waltz', "Don't Wait", 'Shared Song']);

  // Search, by title or composer, without accents or punctuation.
  expect(await listed(page, 'dont')).toEqual(["Don't Wait"]);
  expect(await listed(page, 'jane cafe')).toEqual(['Café Waltz']);
  await expect(songs(page)).toHaveValue('Shared Song'); // Escape changes nothing
  await songs(page).fill('zzz');
  await expect(page.getByText('No matches')).toBeVisible();
  await songs(page).fill('wa');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(songs(page)).toHaveValue("Don't Wait");
  await expect(songs(page)).not.toBeFocused();
  await songs(page).click();
  await page.getByRole('option', { name: 'Café Waltz' }).click();
  await expect(songs(page)).toHaveValue('Café Waltz');

  // Starred charts are a playlist too, the first one. One without its star is still shown, to star again.
  const star = button('Favorite');
  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await expect(lists.locator('option')).toHaveText(['All Charts', 'Favorites', 'Pop Set', 'Swing Set']);
  await lists.selectOption('Favorites');
  expect(await listed(page)).toEqual(['Café Waltz']);
  await button('Trash').hover();
  await expect(button('Delete Chart')).toBeVisible();
  await expect(button('Delete Playlist')).toHaveCount(0);
  await star.click();
  await expect(songs(page)).toHaveValue('Café Waltz');
  await expect(lists.locator('option')).toHaveText(['All Charts', 'Pop Set', 'Swing Set']);
  await star.click();
  await expect(lists).toHaveValue('Favorites');

  // Deleting a playlist leaves the songs that are also in another one, or starred.
  await lists.selectOption('Swing Set');
  await button('Trash').hover();
  await button('Delete Playlist').click();
  await button('Delete 1 Chart').click();
  await expect(lists).toHaveValue('');
  await expect(lists.locator('option')).toHaveText(['All Charts', 'Favorites', 'Pop Set']);
  await page.reload();
  await expect(songs(page)).toBeVisible();
  expect(await listed(page)).toEqual(['Café Waltz', 'Pop Song', 'Shared Song', 'Test Blues', 'Test Vamp']);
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
  await pick('Quality', 'min7');
  await button('Next Bar').click();
  await pick('Root', 'F');
  await pick('Quality', '7');
  await button('Add Chord').click();
  await pick('Root', 'B♭');
  await pick('Quality', '7');
  await button('Bass Note').click();
  await pick('Bass Note', 'D');
  await expect(bar(2)).toHaveAccessibleName('Bar 2: F7 B♭7/D');
  await button('Next Bar').click();
  await pick('Root', 'E♭');
  await button('Next Bar').click();
  await button('Repeat bar').click();
  await expect(bar(4)).toHaveText('%');

  // A repeat sign follows the bar it repeats.
  await bar(3).click();
  await pick('Quality', 'Maj7');
  await expect(bar(4)).toHaveAccessibleName('Bar 4: E♭Maj7');
  await button('Delete Bar').click();
  await expect(bars).toHaveCount(7);
  await button('Undo').click();
  await expect(bar(3)).toHaveAccessibleName('Bar 3: E♭Maj7');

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
  await expect(bars).toHaveText(['Cmin7', 'F7B♭7/D', 'E♭Maj7', '%']);

  // Drag over two bars, then pick a section, then drop a bar by clicking it again.
  const picked = page.getByRole('group', { name: 'Bars' }).locator('[aria-pressed=true]');
  await expect(picked).toHaveText('All');
  await bar(2).hover();
  await page.mouse.down();
  await bar(3).hover();
  await page.mouse.up();
  await expect(picked).toHaveText('Custom');
  await expect(page.locator('.sheet li:not(.out)')).toHaveText([/F7/, /E♭Maj7/]);
  await pick('Bars', 'B');
  await expect(page.locator('.sheet .out')).toHaveCount(2);
  await bar(1).click();
  await expect(picked).toHaveText('Custom');
  await expect(page.locator('.sheet li:not(.out)')).toHaveText([/Cmin7/]);
  await bar(1).click();
  await expect(picked).toHaveText('All');

  // Cancel asks first when something changed, and leaves the chart as it was.
  await button('Edit Chart').click();
  await pick('Root', 'D');
  await button('Cancel').click();
  await button('Discard Changes').click();
  await expect(bars.first()).toHaveText('Cmin7');
});

test('transposing: pick a key, play in it, edit in it, back to the original', async ({ page }) => {
  await page.goto('/#/chart');
  await paste(page, POST);
  const chords = page.locator('.sheet .chord');
  const key = page.getByRole('button', { name: /^Key: / });
  const keys = page.getByRole('group', { name: 'Key' });
  const pick = async (name: string) => {
    await key.click();
    await keys.getByRole('button', { name, exact: true }).click();
    await expect(keys).toHaveCount(0);
  };

  await expect(key).toHaveText('C');
  await key.click();
  await expect(keys.getByRole('button')).toHaveCount(12);
  await page.keyboard.press('Escape');
  await expect(keys).toHaveCount(0);
  await pick('E♭');
  await expect(key).toHaveText('E♭');
  const moved = ['E♭7/G', 'Amin7♭5', 'D7♭9', 'Gmin(Maj7)', '%'];
  await expect(chords).toHaveText(moved);
  await page.reload();
  await expect(chords).toHaveText(moved);
  // Only this chart, and the same chart pasted again is still the same one.
  await paste(page, POST);
  expect(await listed(page)).toHaveLength(2);
  await expect(chords).toHaveText(moved);
  await songs(page).fill('vamp');
  await page.keyboard.press('Enter');
  await expect(key).toHaveText('C');
  await songs(page).fill('blues');
  await page.keyboard.press('Enter');

  // A new title leaves the key it is written in; new chords are written in the key shown.
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Edit Chart').click();
  await expect(chords).toHaveText(moved);
  await page.getByRole('textbox', { name: 'Title' }).fill('Moved Blues');
  await button('Save Chart').click();
  await expect(chords).toHaveText(moved);
  await key.click();
  await expect(page.getByTitle('Original key')).toHaveText('C');
  await keys.getByRole('button', { name: 'C', exact: true }).click();
  await expect(chords).toHaveText(['C7/E', 'F♯min7♭5', 'B7♭9', 'Emin(Maj7)', '%']);
  await pick('E♭');
  await button('Edit Chart').click();
  await page.getByRole('group', { name: 'Quality' }).getByRole('button', { name: 'Maj7', exact: true }).click();
  await button('Save Chart').click();
  await key.click();
  await expect(page.getByTitle('Original key')).toHaveText('E♭');
  await page.keyboard.press('Escape');

  // A chart written here has no key to move from until it is given one.
  await button('Add Chart').click();
  await button('New Chart').click();
  await page.getByRole('group', { name: 'Root', exact: true }).getByRole('button', { name: 'D', exact: true }).click();
  await page.getByRole('group', { name: 'Quality' }).getByRole('button', { name: 'min7', exact: true }).click();
  await button('Save Chart').click();
  await expect(chords).toHaveText(['Dmin7']);
  await expect(key).toHaveCount(0);
  await button('Edit Chart').click();
  await page.getByRole('combobox', { name: 'Key' }).selectOption('Dmin');
  await button('Save Chart').click();
  await pick('F♯min');
  await expect(chords).toHaveText(['F♯min7']);
});
