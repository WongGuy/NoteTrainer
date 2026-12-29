import { test, expect, type Page } from '@playwright/test';
import { HELPER_PORT } from '../../playwright.config';
import { CHORD_PACKS, chordShape, packShapes, voicing } from '../../shared/chordShapes';
import { STANDARD_TUNING } from '../../shared/fretboard';
import { guitar, register, savedAnswers, untilHeard, useHelper, type Heard } from './fixtures';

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

/**
 * A guitar whose strings ring on under each other. About 1 in 100 of its notes goes
 * unheard (crates/dsp/tests/ringing.rs), and is then picked again.
 */
async function ringing() {
  const ws = new WebSocket(`ws://127.0.0.1:${HELPER_PORT}`);
  await new Promise<void>((resolve, reject) => {
    ws.onopen = () => resolve();
    ws.onerror = () => reject(new Error('helper not reachable'));
  });
  return {
    async pluck({ midi, string }: { midi: number; string: number }, heard: Heard) {
      const play = async () => {
        ws.send(JSON.stringify({ type: 'fake_pluck', midi, amp: 0.3, voice: string }));
        await new Promise((r) => setTimeout(r, 450));
      };
      await untilHeard(`MIDI ${midi}`, play, heard);
    },
    /** Every string of a chord in one stroke. */
    async strum(notes: { midi: number; string: number }[], heard: Heard) {
      const play = async () => {
        for (const { midi, string } of notes) {
          ws.send(JSON.stringify({ type: 'fake_pluck', midi, amp: 0.3, voice: string }));
          await new Promise((r) => setTimeout(r, 8));
        }
        await new Promise((r) => setTimeout(r, 450));
      };
      await untilHeard('strum', play, heard);
    },
    close: () => ws.close(),
  };
}

const right = (page: Page, n: number, timeout?: number) => expect(page.locator('.count .ok')).toHaveText(`${n} ✓`, { timeout });
const wrong = (page: Page, n: number, timeout?: number) => expect(page.locator('.count .no')).toHaveText(`${n} ✗`, { timeout });

test('chords with the ASIO helper (fake device): a review, what shows when, results, stats, bass', async ({ page }) => {
  test.setTimeout(150_000);
  await register(page);
  await useHelper(page);
  await expect(page.locator('nav a')).toHaveText(['Fretboard', 'Intervals', 'Chords', 'Chart']);
  await page.locator('nav').getByRole('link', { name: 'Chords' }).click();
  await expect(page.locator('.review')).toHaveText('3 new');
  await expect(page.locator('.pips i')).toHaveCount(packShapes('basic').length);

  const g = await guitar();
  const r = await ringing();
  try {
    await page.getByRole('button', { name: /^Start(?! Audio)/ }).click();
    const first = await chord(page);
    expect(first.id).toBe(packShapes('basic')[0].id);
    await expect(page.locator('.chord')).toHaveCount(3);
    await expect(page.locator('.chord .new')).toHaveCount(3);
    // Only the root's fret shows, until the others are played.
    const root = first.notes.find((n) => n.label === '1')!;
    expect(await strings(page)).toEqual([root.string]);
    const [a, b, ...rest] = [...first.notes].reverse();
    await g.pluck(a.midi, (t) => right(page, 1, t));
    expect(await strings(page, '.done')).toEqual([a.string]);
    // The same note again is a mistake, and so is one that isn't in the chord. Two show the rest.
    await g.pluck(a.midi, (t) => wrong(page, 1, t));
    await expect(page.locator('.fb.bad')).toContainText('repeat');
    expect((await strings(page)).length).toBe(2);
    await g.pluck(root.midi + 1, (t) => wrong(page, 2, t));
    expect(await strings(page)).toEqual(first.notes.map((n) => n.string).sort());
    for (const [i, n] of [b, ...rest].entries()) await g.pluck(n.midi, (t) => right(page, i + 2, t));

    // The others go well, with the strings ringing on; the failed one comes back twice, hidden again.
    let notes = first.notes.length;
    const asked = [first.id];
    while (asked.length < 6) {
      const c = await chord(page);
      asked.push(c.id);
      expect(await strings(page)).toEqual([chordShape(c.id)!.rootString]);
      // One of them is strummed.
      if (asked.length === 3) await r.strum(c.notes, (t) => right(page, notes + c.notes.length, t));
      else
        for (const [i, n] of c.notes.entries()) {
          // The very last note ends the review.
          const over = asked.length === 6 && i === c.notes.length - 1;
          await r.pluck(n, (t) => (over ? expect(page.locator('.results')).toBeVisible({ timeout: t }) : right(page, notes + i + 1, t)));
        }
      notes += c.notes.length;
    }
    const [, ...others] = packShapes('basic').slice(0, 3).map((x) => x.id);
    expect(asked.slice(0, 4)).toEqual([first.id, ...others, first.id]);
    expect(asked[5]).toBe(first.id);

    // The review ends by itself, and there is nothing left of it today.
    await expect(page.locator('.results')).toBeVisible();
    await expect(page.locator('.results .sub').first()).toHaveText('review');
    await expect(page.locator('.review')).toHaveText('None due');
    await expect(page.getByRole('button', { name: /^Start(?! Audio)/ })).toBeDisabled();
    await expect(page.locator('.pips i.learning')).toHaveCount(3);

    await expect.poll(async () => (await savedAnswers(page, 'chord-shapes')).length, { timeout: 15_000 }).toBe(6);
    const answers = await savedAnswers(page, 'chord-shapes');
    expect(answers.map((x) => x.shape)).toEqual(asked);
    expect(answers.map((x) => x.shown)).toEqual([true, false, false, false, false, false]);
    expect(answers.map((x) => x.wrong.length)).toEqual([2, 0, 0, 0, 0, 0]);
    expect(answers.map((x) => x.strummed)).toEqual([false, false, true, false, false, false]);

    // Another pack starts too, and then this one again, each with its own chords.
    const pack = page.getByRole('group', { name: 'Chord pack' });
    await pack.getByRole('button', { name: 'Shell' }).click();
    await page.getByRole('button', { name: /^Start(?! Audio)/ }).click();
    const shell = await chord(page);
    expect(shell.id).toBe(packShapes('shell')[0].id);
    for (const [i, n] of shell.notes.entries()) await r.pluck(n, (t) => right(page, i + 1, t));
    await page.keyboard.press('Space');
    await page.getByRole('button', { name: 'End session' }).click();
    await pack.getByRole('button', { name: 'Basic' }).click();

    // Endless goes on with them, by note: nothing says which fret.
    await page.getByRole('button', { name: 'Endless' }).click();
    await page.getByRole('group', { name: 'Show root as' }).getByRole('button', { name: 'Note' }).click();
    await page.getByRole('button', { name: 'Flats' }).click();
    await page.getByRole('button', { name: /^Again/ }).click();
    const byNote = await chord(page);
    expect(byNote.name).toMatch(/^[DEGAB]b/);
    await expect(page.locator('.chord.current .inlay')).toHaveCount(0);
    // Stuck for a while, it shows.
    await expect.poll(async () => (await strings(page)).length, { timeout: 15_000 }).toBe(byNote.notes.length);
    await page.keyboard.press('Space');
    await page.getByRole('button', { name: 'End session' }).click();

    // Still there after a reload, and drawn in full on the stats page.
    await page.reload();
    await expect(page.locator('.pips i.learning')).toHaveCount(3);
    await page.goto('/#/account');
    await expect(page.getByRole('group', { name: 'Stats for' }).getByRole('button', { name: 'Chords' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('button[data-shape].learning')).toHaveCount(3);
    for (const [i, p] of CHORD_PACKS.entries()) {
      await page.getByRole('group', { name: 'Chord pack' }).getByRole('button').nth(i).click();
      await expect(page.locator('button[data-shape]')).toHaveCount(packShapes(p).length);
    }
    await page.getByRole('button', { name: 'Basic' }).click();
    await page.locator(`button[data-shape="${first.id}"]`).click();
    await expect(page.locator('.tile').filter({ hasText: 'tries' }).locator('.v')).toHaveText('3');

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
