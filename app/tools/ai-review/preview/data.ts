// Made-up practice history for the previews: the same every time.

import type { Chart } from '../../../shared/chart';
import { drawVoicing } from '../../../shared/chordShapes';
import { TREE } from '../../../shared/chordTree';
import { ChordDeck, ChordQueue, chordTry } from '../../../shared/chordSrs';
import { STANDARD_TUNING, boxCells, spelledKey, summarizeRound, spellings, type FretBox, type RoundEvent } from '../../../shared/fretboard';
import { DRILL_INTERVALS, ROOT_FRETS, askable, drawPrompt, type RootChoice } from '../../../shared/intervals';
import { mod12, targetPc } from '../../../shared/theory';
import type { AttemptRecord } from '../../../shared/types';

const DAY = 86_400_000;

function random(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return s / 4_294_967_296;
  };
}

const BOXES: FretBox[] = [
  { loString: 6, hiString: 6, loFret: 0, hiFret: 11 }, // 12x1
  { loString: 2, hiString: 4, loFret: 5, hiFret: 8 }, // 4x3
  { loString: 1, hiString: 3, loFret: 3, hiFret: 3 }, // 1x3, a custom shape on one fret
];

/** `days` back from now, one session per box and one of intervals on each day. */
export function history(days = 8): AttemptRecord[] {
  const r = random(7);
  const out: AttemptRecord[] = [];
  const now = Date.now();
  const add = (a: Omit<AttemptRecord, 'id' | 'responseMs' | 'interrupted' | 'autoPaused' | 'wrong' | 'source'>, slow: number) => {
    const paused = r() < 0.03;
    out.push({
      ...a,
      id: `preview-${out.length}`,
      responseMs: 700 + slow * 250 + r() * 1400,
      interrupted: paused,
      autoPaused: paused,
      wrong: r() < 0.15 ? [60] : [],
      source: 'helper',
    });
  };
  for (let d = days - 1; d >= 0; d--) {
    const start = now - d * DAY - 3_600_000;
    BOXES.forEach((box, b) => {
      for (let i = 0; i < 48; i++) {
        const cells = boxCells(box);
        const c = cells[Math.floor(r() * cells.length)];
        const pc = mod12(c.midi);
        const names = spellings(pc, 'all');
        add(
          {
            segmentId: `session-${d}-${b}`,
            at: start + b * 300_000 + i * 2_000,
            root: names[Math.floor(r() * names.length)],
            interval: '1',
            targetPc: pc,
            mode: 'fretboard',
            midi: c.midi,
            string: c.string,
            fret: c.fret,
            box,
          },
          d,
        );
      }
    });
    // Mostly the first intervals, so later shapes have few tries or none.
    for (let i = 0; i < 90; i++) {
      const roots: RootChoice = { by: 'fret', frets: [5, 6, 7, 8] };
      const asks = askable([DRILL_INTERVALS[Math.floor(r() ** 2 * 15)]], roots, STANDARD_TUNING);
      const p = drawPrompt(asks[Math.floor(r() * asks.length)], roots, STANDARD_TUNING, null, r);
      add(
        {
          segmentId: `intervals-${d}`,
          at: start + 1_800_000 + i * 2_000,
          root: p.root,
          interval: p.interval,
          targetPc: targetPc(p.root, p.interval),
          mode: 'intervals',
          midi: p.answer.midi,
          string: p.answer.string,
          fret: p.answer.fret,
          rootString: p.from.string,
          rootFret: p.from.fret,
        },
        d,
      );
    }
  }
  return [...out, ...chords(days)];
}

/** A review of the first chords on each day but today, so there are some due. */
function chords(days: number): AttemptRecord[] {
  const r = random(11);
  const out: AttemptRecord[] = [];
  const deck = new ChordDeck(TREE.filter((c) => ['major', 'minor', 'maj'].includes(c.id)).flatMap((c) => c.shapes.map((s) => s.shape)), new Date().getTimezoneOffset());
  for (let d = days - 1; d > 0; d--) {
    let at = Date.now() - d * DAY;
    deck.to(at);
    const queue = new ChordQueue(deck, true);
    for (let shape = queue.next(); shape; shape = queue.next()) {
      const v = drawVoicing(shape, { by: 'fret', frets: ROOT_FRETS }, STANDARD_TUNING, null, r);
      const responseMs = Math.round(v.notes.length * (900 + d * 150 + r() * 900));
      const wrong = r() < 0.25 ? [40, 41].slice(0, r() < 0.5 ? 1 : 2) : [];
      at += responseMs;
      const a: AttemptRecord = {
        id: `preview-chord-${out.length}`,
        segmentId: `chords-${d}`,
        at,
        root: v.root,
        interval: '1',
        targetPc: targetPc(v.root, '1'),
        responseMs,
        interrupted: false,
        autoPaused: false,
        wrong,
        source: 'helper',
        mode: 'chord-shapes',
        midi: v.notes[0].midi,
        string: shape.rootString,
        fret: v.rootFret,
        shape: shape.id,
        shown: wrong.length > 1,
        picks: v.notes.map((n, i) => [n.string, Math.round((responseMs * (i + 1)) / v.notes.length)]),
      };
      out.push(a);
      deck.add(chordTry(a)!);
      queue.done();
    }
  }
  return out;
}

/** One try of one square. */
export const oneTry = (): AttemptRecord[] => history(1).filter((a) => a.mode === 'fretboard').slice(0, 1);

/** A minute of intervals, with a few misses, some in the wrong octave. */
export function intervalRound() {
  const r = random(5);
  const names = ['b3', '3', 'b5', '5', 'b7', '7'];
  const events: RoundEvent[] = [];
  for (let t = 1500; t < 60_000; t += 1200 + r() * 1800) {
    const name = names[Math.floor(r() * names.length)];
    if (r() < 0.25) events.push({ t: t - 600, name, midi: 47, ok: false, outside: r() < 0.4 });
    events.push({ t, name, midi: 52, ok: true, ms: 1100 + r() * 1800 });
  }
  return summarizeRound(events, 60_000);
}

/** A made-up chart: every kind of bar the page draws. */
export const CHART: Chart = {
  id: 'chart',
  title: 'Turtle Blues',
  composer: 'Doe Jane',
  key: 'C-',
  bars: [
    { section: 'A', repeatStart: true, chords: [{ root: 'C', quality: 'm7' }] },
    { chords: [{ root: 'F', quality: '7' }, { root: 'Bb', quality: '7', bass: 'D' }] },
    { ending: 1, repeatEnd: 2, chords: [{ root: 'Eb', quality: 'maj7' }] },
    { ending: 2, double: true, chords: [{ root: 'Eb', quality: 'maj7' }] },
    { section: 'B', chords: [{ root: 'D', quality: 'm7b5' }, { root: 'G', quality: '7b9' }] },
    { double: true, chords: [{ root: 'C', quality: 'm6' }] },
  ],
};

/** A minute of notes, with a few misses. */
export function round(box: FretBox) {
  const cells = boxCells(box);
  const r = random(3);
  const events: RoundEvent[] = [];
  for (let t = 1500; t < 60_000; t += 1200 + r() * 1500) {
    const { string, fret, midi } = cells[Math.floor(r() * cells.length)];
    const names = spellings(midi, 'all');
    const name = names[Math.floor(r() * names.length)];
    if (r() < 0.2) events.push({ t: t - 600, name, midi: midi + 1, ok: false });
    events.push({ t, name, midi, ok: true, ms: 1200 + r() * 900, square: { string, fret } });
  }
  return summarizeRound(events, 60_000);
}

/** Notes per minute before that round, for every square and name. */
export function averages(box: FretBox): Record<string, number> {
  const r = random(8);
  return Object.fromEntries(
    boxCells(box).flatMap((c) => spellings(c.midi, 'all').map((name) => [spelledKey(c.string, c.fret, name), 28 + r() * 20])),
  );
}
