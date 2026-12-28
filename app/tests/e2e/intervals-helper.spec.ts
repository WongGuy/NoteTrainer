import { test, expect, type Page } from '@playwright/test';
import { REACH } from '../../shared/intervals';
import { INSTRUMENTS, type InstrumentId } from '../../shared/instruments';
import { interval, mod12 } from '../../shared/theory';
import { guitar, noteCounts, register, stat, useHelper } from './fixtures';

type Guitar = Awaited<ReturnType<typeof guitar>>;

/** What is asked, read off the page (the tab staff's current prompt, or Learn's neck), with its root's pitch and its answer worked out from the string's pitches alone. */
async function target(page: Page, inst: InstrumentId = 'guitar') {
  const board = page.locator('svg[data-root]');
  const name = (await page.locator('.prompt.current .interval, span.interval').textContent())!.trim();
  const [string, fret] = (await board.getAttribute('data-root'))!.split(':').map(Number);
  const on = Number(await board.getAttribute('data-target'));
  const { tuning } = INSTRUMENTS[inst];
  const open = (s: number) => tuning[tuning.length - s];
  const pc = mod12(open(string) + fret + interval(name).semitones);
  const frets = Array.from({ length: 2 * REACH + 1 }, (_, i) => fret - REACH + i).filter((f) => f >= 0);
  const hits = frets.filter((f) => mod12(open(on) + f) === pc);
  expect(hits, `${name} from ${string}:${fret} on string ${on}`).toHaveLength(1);
  // Up across guitar's G-B pair the answer is a fret higher than its shape, down across it a fret lower.
  const over = inst === 'guitar' && string >= 3 !== on >= 3;
  const fourths = hits[0] + (string >= 3 ? -1 : 1);
  return { name, fret, on: hits[0], fourths: over && fourths >= 0 ? [String(fourths)] : [], label: (await page.locator('.prompt.current .root-label, svg[data-root] > .root-label').textContent())!, root: open(string) + fret, midi: open(on) + hits[0] };
}

/** The frets the answer's circle and the dotted one are at. */
const shown = (page: Page, circle: 'answer' | 'fourths') =>
  page.locator(`svg[data-root] .${circle}`).evaluateAll((all) => all.map((c) => c.getAttribute('data-fret')));

/** The root is green, and the interval isn't, until the root is played. */
async function playRoot(page: Page, g: Guitar, midi: number, answers: string[] = []) {
  const root = page.locator('svg[data-root] :is(.prompt, .root).due');
  const interval = page.locator('svg[data-root] :is(.prompt.answering, .string.target:not(.next))');
  await expect(root).toBeVisible();
  await expect(interval).toHaveCount(0);
  await g.pluck(midi);
  await expect(root).toHaveCount(0);
  await expect(interval).toHaveCount(1);
  expect(await shown(page, 'answer')).toEqual(answers);
}

async function answer(page: Page, g: Guitar, n: number, inst?: InstrumentId) {
  const t = await target(page, inst);
  await playRoot(page, g, t.root);
  await g.pluck(t.midi);
  await expect(page.locator('.count .ok')).toHaveText(`${n} ✓`);
  return t;
}

const start = (page: Page) => page.getByRole('button', { name: /^(Start(?! Audio)|Again)\b/ }).click();
const endSession = async (page: Page) => {
  await page.keyboard.press('Space');
  await page.getByRole('button', { name: 'End session' }).click();
};

test('intervals with the ASIO helper (fake device): fret and note prompts, results, saved answers, bass', async ({ page }) => {
  test.setTimeout(120_000);
  await register(page);
  await useHelper(page);
  await page.locator('nav').getByRole('link', { name: 'Intervals' }).click();
  await page.getByRole('button', { name: 'Endless' }).click();

  const g = await guitar();
  try {
    // At fret 5, the default.
    await start(page);
    // The next prompts show too, without their answers.
    await expect.poll(() => page.locator('svg[data-root] .prompt').count()).toBeGreaterThan(2);
    await expect(page.locator('svg[data-root] .answer')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Foundational' })).toHaveCount(0);
    // The root comes first: its answer, or the root in another octave, gets a ✗ but isn't counted.
    const first = await target(page);
    await g.pluck(first.midi);
    await expect(page.locator('.fb.bad')).toBeVisible();
    await g.pluck(first.root + 12);
    await expect(page.locator('.fb.bad')).toContainText('wrong octave');
    await expect(page.locator('.count')).toContainText('0 ✗');
    expect(await target(page)).toEqual(first);
    await playRoot(page, g, first.root);
    // The right note in another octave is wrong, and the prompt stays.
    await g.pluck(first.midi + 12);
    await expect(page.locator('.fb.bad')).toContainText('wrong octave');
    expect(await target(page)).toEqual(first);
    // The miss shows the answer.
    expect(await shown(page, 'answer')).toEqual([String(first.on)]);
    expect(await shown(page, 'fourths')).toEqual(first.fourths);
    await g.pluck(first.midi);
    await expect(page.locator('.count .ok')).toHaveText('1 ✓');
    for (let i = 2; i <= 8; i++) {
      const t = await answer(page, g, i);
      expect([t.fret, t.label]).toEqual([5, '5']);
      expect(['3', '5', '7', 'b3', 'b5', 'b7']).toContain(t.name);
    }
    await endSession(page);
    expect(await noteCounts(page)).toEqual({ right: 8, wrong: 0, outside: 1 });
    await expect(page.locator('.by-interval thead th[scope=col]').first()).toBeVisible();

    // By note, on two notes.
    await page.getByRole('group', { name: 'Show root as' }).getByRole('button', { name: 'Note' }).click();
    await page.getByRole('button', { name: 'Flats' }).click();
    await page.getByRole('group', { name: 'Interval presets' }).getByRole('button', { name: 'All' }).click();
    await start(page);
    for (let i = 1; i <= 6; i++) expect(['Db', 'Eb', 'Gb', 'Ab', 'Bb']).toContain((await answer(page, g, i)).label);
    await endSession(page);
    await expect(stat(page, 'notes')).toHaveText('6/0/0');

    // The answers and choices are on the server.
    const saved = await page.evaluate(async () => {
      for (let i = 0; i < 40; i++) {
        const { tries } = (await (await fetch('/api/intervals?instrument=guitar')).json()) as { tries: { wrong: number }[] };
        if (tries.length >= 14) return tries.map((t) => t.wrong);
        await new Promise((r) => setTimeout(r, 250));
      }
      return null;
    });
    expect(saved).toHaveLength(14);
    expect(saved!.reduce((s, n) => s + n, 0)).toBe(1);

    // Learn: on the neck, one prompt at a time, its answer showing from the start. It is saved, but apart from the rest.
    await page.getByRole('group', { name: 'Session ends by' }).getByRole('button').first().click();
    await expect(page.getByRole('button', { name: 'Learn' })).toHaveAttribute('aria-pressed', 'true');
    const sent: { mode: string }[] = [];
    let accepted = 0;
    page.on('response', async (r) => {
      if (!r.url().endsWith('/api/sync') || !r.ok()) return;
      sent.push(...(r.request().postDataJSON() as { attempts: { mode: string }[] }).attempts);
      accepted += ((await r.json()) as { accepted: number }).accepted;
    });
    await start(page);
    await expect(page.locator('svg[data-root] .neck')).toBeVisible();
    await expect(page.locator('.tab')).toHaveCount(0);
    for (let i = 1; i <= 3; i++) {
      const t = await target(page);
      expect(await shown(page, 'answer')).toEqual([String(t.on)]);
      expect(await shown(page, 'fourths')).toEqual(t.fourths);
      await playRoot(page, g, t.root, [String(t.on)]);
      await g.pluck(t.midi);
      await expect(page.locator('.count .ok')).toHaveText(`${i} ✓`);
    }
    await endSession(page);
    await expect(page.locator('.results .sub').first()).toHaveText('learn');
    await expect.poll(() => accepted, { timeout: 15_000 }).toBe(3);
    expect(sent.map((a) => a.mode)).toEqual(Array(3).fill('intervals-learn'));
    expect(
      await page.evaluate(async () => ((await (await fetch('/api/intervals?instrument=guitar')).json()) as { tries: unknown[] }).tries.length),
    ).toBe(14);

    // Stats: each shape around the root, without Learn's answers.
    const steps = await page.evaluate(
      async () => ((await (await fetch('/api/intervals/steps?instrument=guitar&range=all&by=day')).json()) as { steps: { total: number }[] }).steps,
    );
    expect(steps.reduce((n, s) => n + s.total, 0)).toBe(14);
    const named = await page.evaluate(
      async () =>
        ((await (await fetch('/api/intervals/steps?instrument=guitar&range=all&by=day&names=1')).json()) as { steps: { name: string; total: number }[] }).steps,
    );
    expect(named.every((s) => s.name)).toBe(true);
    expect(named.reduce((n, s) => n + s.total, 0)).toBe(14);
    await page.goto('/#/account');
    await page.getByRole('group', { name: 'Stats for' }).getByRole('button', { name: 'Intervals' }).click();
    await expect(page.locator('[data-shape]')).toHaveCount(36);
    await expect(page.locator('[data-shape].played')).toHaveCount(steps.length);
    // Selected and let go as on the Fretboard view: nothing at first, then by clicks on the map or away, or Escape.
    const played = page.locator('[data-shape].played').first();
    const pressed = page.locator('[data-shape][aria-pressed=true]');
    await expect(pressed).toHaveCount(0);
    await played.click();
    await expect(pressed).toHaveCount(1);
    await played.click();
    await expect(pressed).toHaveCount(0);
    await played.click();
    await page.keyboard.press('Escape');
    await expect(pressed).toHaveCount(0);
    await played.click();
    await page.locator('[data-shape]:not(.played)').first().click();
    await expect(pressed).toHaveCount(0);
    await played.click();
    await page.locator('.stats').click({ position: { x: 5, y: 5 } });
    await expect(pressed).toHaveCount(0);
    await page.locator('nav').getByRole('link', { name: 'Intervals' }).click();

    await page.waitForTimeout(1200);
    await page.reload();
    await expect(page.getByRole('group', { name: 'Interval presets' }).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Flats' })).toHaveAttribute('aria-pressed', 'true');

    // Bass has its own input, choices and four strings.
    await page.getByRole('group', { name: 'Instrument' }).getByRole('button', { name: 'Bass' }).click();
    await useHelper(page);
    await page.locator('nav').getByRole('link', { name: 'Intervals' }).click();
    await expect(page.getByRole('button', { name: 'Foundational' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Random' }).click();
    const frets = page.getByRole('group', { name: 'Fret', exact: true }).getByRole('button');
    await expect(frets.and(page.locator('[aria-pressed=true]'))).toHaveCount(12);
    await frets.nth(6).click();
    await frets.nth(4).click();
    await expect(frets.and(page.locator('[aria-pressed=true]'))).toHaveText(['5', '6', '7']);
    await page.getByRole('button', { name: 'Endless' }).click();
    await start(page);
    await expect(page.locator('svg[data-root] .sname')).toHaveCount(4);
    for (let i = 1; i <= 6; i++) expect([5, 6, 7]).toContain((await answer(page, g, i, 'bass')).fret);
    await endSession(page);

    // One note.
    await page.getByRole('group', { name: 'Show root as' }).getByRole('button', { name: 'Note' }).click();
    await page.getByRole('button', { name: 'One' }).click();
    await page.getByRole('group', { name: 'Note', exact: true }).getByRole('button', { name: 'Bb' }).click();
    await start(page);
    for (let i = 1; i <= 4; i++) expect((await answer(page, g, i, 'bass')).label).toBe('Bb');
  } finally {
    g.close();
  }
});
