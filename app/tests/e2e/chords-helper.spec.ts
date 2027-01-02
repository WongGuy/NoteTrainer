import { test, expect, type Page } from '@playwright/test';
import { chordShape, voicing } from '../../shared/chordShapes';
import { LESSONS, MIX_SHAPES, TREE, treeChord } from '../../shared/chordTree';
import { FRET_COUNT, STANDARD_TUNING } from '../../shared/fretboard';
import { guitar, register, ringing, savedAnswers, useHelper } from './fixtures';

/** The chord to play, read off its diagram, with each note's pitch worked out from its shape. */
async function chord(page: Page) {
  const board = page.locator('.chord.current svg');
  await expect(board).toHaveCount(1);
  const shape = chordShape((await board.getAttribute('data-shape'))!)!;
  const [string, fret] = (await board.getAttribute('data-root'))!.split(':').map(Number);
  expect(string).toBe(shape.rootString);
  return { id: shape.id, fret, notes: voicing(shape, 'C', fret, STANDARD_TUNING).notes, name: (await page.locator('.chord.current .name').textContent())!.trim() };
}

/** The strings whose fret shows on the neck, and those shown as played. */
const strings = (page: Page, which = '') =>
  page.locator(`.chord.current svg [data-string]${which}`).evaluateAll((all) => all.map((c) => Number(c.getAttribute('data-string'))).sort());

const right = (page: Page, n: number, timeout?: number) => expect(page.locator('.count .ok')).toHaveText(`${n} ✓`, { timeout });
const wrong = (page: Page, n: number, timeout?: number) => expect(page.locator('.count .no')).toHaveText(`${n} ✗`, { timeout });

test('chords with the ASIO helper (fake device): the mix, what shows when, picked chords, results, stats, bass', async ({ page }) => {
  test.setTimeout(150_000);
  await register(page);
  await useHelper(page);
  await expect(page.locator('nav a')).toHaveText(['Fretboard', 'Intervals', 'Chords', 'Chart']);
  await page.locator('nav').getByRole('link', { name: 'Chords' }).click();
  // Nothing is picked: Start plays the mix, and no shapes show.
  const plays = page.locator('.plays');
  await expect(plays).toHaveText('Mix');
  await expect(page.getByRole('button', { name: 'Time', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const spot = (id: string) => page.locator(`.map [data-chord="${id}"]`);
  await expect(page.locator('.map [data-chord]')).toHaveCount(TREE.length);
  await expect(page.locator('.map .chord.next')).toHaveCount(4);
  await expect(page.locator('article[data-shape]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Endless' }).click();

  const g = await guitar();
  const r = await ringing();
  try {
    await page.getByRole('button', { name: /^Start(?! Audio)/ }).click();
    const first = await chord(page);
    expect(first.id).toBe(MIX_SHAPES[0].id);
    await expect(page.locator('.chord')).toHaveCount(3);
    await expect(page.locator('.chord .new')).toHaveCount(3);
    // No fret shows until it is played, but the root's.
    const root = first.notes.find((n) => n.label === '1')!;
    const number = page.locator('.chord.current svg .fret');
    expect(await strings(page)).toEqual([root.string]);
    // It is in the same column for every chord, which says nothing of the shape.
    const column = (i: number) => page.locator('.chord svg').nth(i).locator('.tone[data-string]').evaluate((e) => (e as SVGElement).style.transform.split(',')[0]);
    expect(await column(1)).toBe(await column(0));
    expect(await column(2)).toBe(await column(0));
    await expect(number).toHaveText(`${first.fret}`);
    await expect(page.locator('.chord.current svg')).toHaveAttribute('aria-label', new RegExp(`, fret ${first.fret}$`));
    const [a, b, ...rest] = [...first.notes].reverse();
    expect(a).not.toEqual(root);
    await g.pluck(a.midi, (t) => right(page, 1, t));
    expect(await strings(page, '.done')).toEqual([a.string]);
    // The same note again goes by. Two that aren't in the chord show the rest.
    await g.pluck(a.midi);
    await g.pluck(root.midi + 1, (t) => wrong(page, 1, t));
    expect(await strings(page)).toEqual([a.string, root.string].sort());
    await g.pluck(root.midi + 1, (t) => wrong(page, 2, t));
    await expect(number).toHaveText(`${first.fret}`);
    expect(await strings(page)).toEqual(first.notes.map((n) => n.string).sort());
    for (const [i, n] of [b, ...rest].entries()) await g.pluck(n.midi, (t) => right(page, i + 2, t));

    // The others go well, with the strings ringing on; the failed one comes back, hidden again.
    let notes = first.notes.length;
    const asked = [first.id];
    while (asked.length < 5) {
      const c = await chord(page);
      asked.push(c.id);
      expect(await strings(page)).toEqual([chordShape(c.id)!.rootString]);
      // One of them is strummed.
      if (asked.length === 3) await r.strum(c.notes, (t) => right(page, notes + c.notes.length, t));
      else
        for (const [i, n] of c.notes.entries()) await r.pluck(n, (t) => right(page, notes + i + 1, t));
      notes += c.notes.length;
    }
    expect(asked.slice(0, 4)).toEqual([...MIX_SHAPES.slice(0, 3).map((x) => x.id), first.id]);

    const endSession = async () => {
      await page.keyboard.press('Space');
      await page.getByRole('button', { name: 'End session' }).click();
    };
    await endSession();
    await expect(page.locator('.results')).toBeVisible();
    await expect(page.locator('.results .sub').first()).toHaveText('endless');
    await expect(spot('major')).toHaveClass(/\bon\b/);

    await expect.poll(async () => (await savedAnswers(page, 'chord-shapes')).length, { timeout: 15_000 }).toBe(5);
    const answers = await savedAnswers(page, 'chord-shapes');
    expect(answers.map((x) => x.shape)).toEqual(asked);
    expect(answers.map((x) => x.shown)).toEqual([true, false, false, false, false]);
    expect(answers.map((x) => x.wrong.length)).toEqual([2, 0, 0, 0, 0]);
    expect(answers.map((x) => x.strummed)).toEqual([false, false, true, false, false]);

    // A chord picked on the map shows its shapes, and is all that is played.
    const shapesOf = (id: string) => TREE.find((c) => c.id === id)!.shapes.map((x) => x.shape.id);
    const cards = page.locator('article[data-shape]');
    const chips = plays.locator('.pick');
    const others = plays.getByRole('switch', { name: 'Include other chords' });
    await spot('maj13').click();
    await expect(cards).toHaveCount(shapesOf('maj13').length);
    await expect(others).not.toBeChecked();
    await page.locator('.head').getByRole('button', { name: 'Again' }).click();
    const asks = () => page.locator('.chord svg').evaluateAll((all) => all.map((x) => x.getAttribute('data-shape')!));
    await expect.poll(async () => (await asks()).length).toBe(3);
    for (const id of await asks()) expect(shapesOf('maj13')).toContain(id);
    await endSession();
    // Nothing was played: back to the page as it was, with the pick. With the others added they take turns.
    await others.check();
    await page.getByRole('button', { name: /^Start(?! Audio)/ }).first().click();
    await expect.poll(async () => (await asks()).map((id) => shapesOf('maj13').includes(id))).toEqual([true, false, true]);
    await endSession();
    await expect(others).toBeChecked();
    // A lesson's name picks all of it, and drops it again. Another click on a chord drops that.
    const triads = page.locator('.map').getByRole('button', { name: 'Triads', exact: true });
    await triads.click();
    await expect(chips).toHaveText(['Triads×', 'Maj13×']);
    // Their shapes are listed in the map's order, whatever was picked first.
    await expect(page.locator('.head h3')).toHaveText(['Maj triad', 'min triad', 'dim triad', 'aug triad', 'Maj13']);
    await expect(page.locator('.panel h4')).toHaveText([1, 2, 3, 4].flatMap(() => ['Root Position', 'First Inversion', 'Second Inversion']));
    await spot('minor').click();
    await expect(chips).toHaveText(['Maj triad×', 'dim triad×', 'aug triad×', 'Maj13×']);
    await triads.click();
    await plays.getByRole('button', { name: 'Remove Maj13' }).click();
    await expect(chips).toHaveText(['Triads×']);
    await triads.click();
    await expect(plays).toHaveText('Mix');
    await spot('major').click();
    await expect(others).not.toBeChecked();
    // A skipped shape isn't asked, and with all of them skipped there is nothing to start.
    const majors = shapesOf('major');
    // A group's switch does all of its shapes.
    const groups = page.locator('h4 .switch');
    const isOn = page.locator('article input:checked');
    await groups.nth(0).uncheck();
    await expect(isOn).toHaveCount(8);
    await page.locator('article input').nth(1).check();
    await expect(isOn).toHaveCount(9);
    await expect(groups.nth(0)).toHaveJSProperty('indeterminate', true);
    await groups.nth(0).check();
    await expect(isOn).toHaveCount(12);
    await expect(groups.nth(0)).toHaveJSProperty('indeterminate', false);
    for (const id of majors) await page.locator(`article[data-shape="${id}"] input`).uncheck();
    await expect(page.getByRole('button', { name: /^Start(?! Audio)/ }).first()).toBeDisabled();
    for (const id of majors.filter((_, i) => i !== 1)) await page.locator(`article[data-shape="${id}"] input`).check();

    // Only the major triads, by note: nothing says which fret.
    await page.getByRole('group', { name: 'Show root as' }).getByRole('button', { name: 'Note' }).click();
    await page.getByRole('button', { name: 'Flats' }).click();
    await page.getByRole('button', { name: /^Start(?! Audio)/ }).first().click();
    const byNote = await chord(page);
    expect(byNote.name).toMatch(/^[DEGAB]♭/);
    await expect(page.locator('.chord.current .inlay')).toHaveCount(0);
    await expect(number).toHaveCount(0);
    expect(await strings(page)).toEqual([]);
    // The shape counts 12 frets up as well, picked and strummed.
    let count = 0;
    const byNotes: string[] = [];
    for (let ups = 0; ups < 2; ) {
      const c = await chord(page);
      const up = Math.max(...c.notes.map((n) => n.fret)) + 12 <= FRET_COUNT;
      const played = c.notes.map((n) => ({ ...n, midi: n.midi + (up ? 12 : 0) }));
      if (up && ups++) await r.strum(played, (t) => right(page, count + played.length, t));
      else for (const [i, n] of played.entries()) await r.pluck(n, (t) => right(page, count + i + 1, t));
      count += played.length;
      byNotes.push(c.id);
    }
    await wrong(page, 0);
    for (const id of byNotes) expect(majors.filter((_, i) => i !== 1)).toContain(id);
    // Stuck for a while, it shows, and says where its root is.
    const stuck = await chord(page);
    await expect.poll(async () => (await strings(page)).length, { timeout: 15_000 }).toBe(stuck.notes.length);
    await expect(number).toHaveText(`${stuck.fret}`);
    await expect(page.locator('.chord svg .fret')).toHaveCount(1);
    await endSession();

    // Still there after a reload, and drawn in full on the stats page.
    await page.reload();
    await expect(plays.locator('.pick')).toHaveText(['Maj triad×']);
    const met = [...new Set([...asked, ...byNotes])];
    await expect(page.locator('article.on')).toHaveCount(met.filter((id) => majors.includes(id)).length);
    await expect(page.locator('article input:not(:checked)')).toHaveCount(1);
    // By the next day the picks are gone, and Start plays the mix.
    await page.evaluate(() => {
      const picks = JSON.parse(localStorage.getItem('nt.chordPicks')!);
      localStorage.setItem('nt.chordPicks', JSON.stringify({ ...picks, day: picks.day - 1 }));
    });
    await page.reload();
    await expect(plays).toHaveText('Mix');
    await page.goto('/#/account');
    await expect(page.getByRole('group', { name: 'Stats for' }).getByRole('button', { name: 'Chords' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('button[data-shape].learning')).toHaveCount(met.filter((id) => treeChord(id)!.lesson === 0).length);
    const lessons = page.getByRole('group', { name: 'Lesson' });
    for (const i of LESSONS.keys()) {
      await lessons.getByRole('button').nth(i).click();
      await expect(page.locator('button[data-shape]')).toHaveCount(TREE.filter((c) => c.lesson === i).flatMap((c) => c.shapes).length);
    }
    await lessons.getByRole('button', { name: 'Triads' }).click();
    await page.locator(`button[data-shape="${first.id}"]`).click();
    await expect(page.locator('.tile').filter({ hasText: 'tries' }).locator('.v')).toHaveText(`${asked.filter((id) => id === first.id).length + byNotes.filter((id) => id === first.id).length}`);

    // Bass has no chord shapes.
    await page.goto('/#/chords');
    await page.getByRole('group', { name: 'Instrument' }).getByRole('button', { name: 'Bass' }).click();
    await expect(page.locator('nav a')).toHaveText(['Fretboard', 'Intervals', 'Chart']);
    await expect(page.locator('nav a.active')).toHaveText('Fretboard');
    await page.getByRole('group', { name: 'Instrument' }).getByRole('button', { name: 'Guitar' }).click();
    await expect(page.locator('nav a.active')).toHaveText('Chords');
  } finally {
    g.close();
    r.close();
  }
});
