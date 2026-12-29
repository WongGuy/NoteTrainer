// Chord charts: chord symbols and the tones in them, a chart as written (bars, with
// repeats, endings and jumps), and the order its bars are played in. Knows nothing
// of where a chart came from (ireal.ts reads iReal Pro's).

import { ai } from './ai';
import { pitchClass, transposeNote } from './theory';

export interface ChartChord {
  /** Spelled as written: any letter with one sharp or flat at most, so also Cb or E#. */
  root: string;
  /** As shown after the root: "", "m7", "7b9" (see chordTones). */
  quality: string;
  /** The note under the slash. Shown, never asked. */
  bass?: string;
}

/** Where a D.C. or D.S. goes back to, and what ends the piece after it. */
export interface Jump {
  from: 'start' | 'segno';
  /** The end of the piece when missing. */
  to?: 'fine' | 'coda' | { ending: number };
}

/** A bar as written. Its marks sit where a lead sheet has them. */
export interface Bar {
  chords: ChartChord[];
  /** Shown as a repeat sign: the same as the bar this many back (`chords` holds them all the same). */
  same?: 1 | 2;
  /** "N.C.": nothing to play. */
  noChord?: boolean;
  /** Section letter or name, on its first bar. */
  section?: string;
  /** e.g. "3/4", on the bar it starts from. */
  time?: string;
  repeatStart?: boolean;
  /** Times the repeat ending here is played. */
  repeatEnd?: number;
  /** The first bar of this ending. */
  ending?: number;
  /** A double bar line after it. */
  double?: boolean;
  segno?: boolean;
  /** To the coda, `before` or `after` this bar; on the last coda sign, where the coda starts. */
  coda?: 'before' | 'after';
  fine?: boolean;
  jump?: Jump;
}

export interface Chart {
  id: string;
  title: string;
  composer: string;
  /** e.g. "Eb" or "C-" (minor); empty when unknown. */
  key: string;
  bars: Bar[];
  /** The key it was moved to, written as `key` is; `key` and `bars` stay as they were. Missing when not moved. */
  playedIn?: string;
  /** The playlists it is in, by name: iReal Pro's that it came in, and Favorites. Missing or empty for none. */
  playlists?: string[];
}

// ---- Chords ----------------------------------------------------------------

/** The parts of a chord that can be asked. */
export const CHORD_PARTS = ['1', '3', '5', '7', 'ext'] as const;
export type ChordPart = (typeof CHORD_PARTS)[number];

export interface ChordTone {
  part: ChordPart;
  /** Its interval from the root (INTERVALS in theory.ts). */
  interval: string;
}

/** Other ways to write the same thing, longest first where one holds another. */
const SPELLINGS: [RegExp, string][] = [
  [/[()\s,]/g, ''],
  [/♭/g, 'b'],
  [/♯/g, '#'],
  [/Δ|△|\^/g, 'maj'],
  [/ø|h(?=\d|$)/g, 'half'],
  [/°|o(?=\d|$)/g, 'dim'],
  [/\+|aug/g, 'aug'],
  [/^(-|min|mi(?!n))/, 'm'],
  [/M(?=\d|$)|Maj|MA|Ma/g, 'maj'],
];

/**
 * The tones of a chord quality, low to high; null when it can't be read. Reads
 * iReal Pro's names (^7, -7, h7, o7) and the usual ones.
 */
export function chordTones(quality: string): ChordTone[] | null {
  let s = SPELLINGS.reduce((q, [from, to]) => q.replace(from, to), quality);
  /** Take a piece off the front. */
  const eat = (re: RegExp): RegExpExecArray | null => {
    const m = new RegExp(`^(?:${re.source})`).exec(s);
    if (m) s = s.slice(m[0].length);
    return m;
  };

  let third: string | null = '3';
  let fifth = '5';
  let seventh: string | null = null;
  const ext = new Set<string>();

  if (eat(/half7?/)) {
    [third, fifth, seventh] = ['b3', 'b5', 'b7'];
  } else if (eat(/dim7/)) {
    [third, fifth, seventh] = ['b3', 'b5', 'bb7'];
  } else if (eat(/dim/)) {
    [third, fifth] = ['b3', 'b5'];
  } else if (eat(/m(?!aj)/)) {
    third = 'b3';
  } else if (eat(/aug/)) {
    fifth = '#5';
  }
  const major = !!eat(/maj/);

  const stack = eat(/69|6\/9|13|11|9|7|6|5|2/)?.[0];
  if (stack === '5') third = null;
  else if (stack === '2') ext.add('9');
  else if (stack === '6' || stack === '69' || stack === '6/9') {
    seventh = '6';
    if (stack !== '6') ext.add('9');
  } else if (stack) {
    seventh ??= major ? '7' : 'b7';
    if (stack !== '7') ext.add('9');
    if (stack === '11') {
      ext.add('11');
      if (third === '3') third = null; // the 11 clashes with it
    }
    if (stack === '13') ext.add('13');
  }

  while (s) {
    if (eat(/alt/)) {
      fifth = '#5';
      ext.add('#9');
    } else if (eat(/sus2/)) third = '2';
    else if (eat(/sus4?/)) third = '4';
    else if (eat(/add3/)) ext.add('3');
    else if (eat(/add2/)) ext.add('9');
    else if (eat(/add4/)) ext.add('11');
    else if (eat(/aug/)) fifth = '#5';
    else {
      const alter = eat(/(add|maj)?([b#]?)(13|11|9|7|6|5)/);
      if (!alter) return null;
      const [, word, acc, degree] = alter;
      if (degree === '5') fifth = `${acc}5`;
      else if (degree === '7') seventh = word === 'maj' ? '7' : `${acc || 'b'}7`;
      else if (degree === '6' && !acc) seventh ??= '6';
      else ext.add(acc + degree);
    }
  }

  const tones: ChordTone[] = [{ part: '1', interval: '1' }];
  if (third) tones.push({ part: '3', interval: third });
  // A 7sus with its third added back asks it there, after the 4.
  if (ext.delete('3')) tones.splice(1, 0, { part: '3', interval: '3' });
  tones.push({ part: '5', interval: fifth });
  if (seventh) tones.push({ part: '7', interval: seventh });
  if (ext.has('b9') || ext.has('#9')) ext.delete('9'); // 13b9: the 9 in it is the flat one
  const order = ['b6', 'b9', '9', '#9', '11', '#11', 'b13', '13'];
  if ([...ext].some((x) => !order.includes(x))) return null;
  return [...tones, ...order.filter((x) => ext.has(x)).map((interval): ChordTone => ({ part: 'ext', interval }))];
}

const sameChord = (a: ChartChord, b: ChartChord) =>
  a.root === b.root && a.quality === b.quality && (a.bass ?? '') === (b.bass ?? '');

export const chordText = (c: ChartChord) => `${c.root}${c.quality}${c.bass ? `/${c.bass}` : ''}`;

// ---- Keys ------------------------------------------------------------------

const MAJOR_KEYS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const MINOR_KEYS = ['C-', 'C#-', 'D-', 'Eb-', 'E-', 'F-', 'F#-', 'G-', 'G#-', 'A-', 'Bb-', 'B-'];
export const KEYS = [...MAJOR_KEYS, ...MINOR_KEYS];

/** As shown: "Cm" for "C-". */
export const keyName = (key: string) => key.replace('-', 'm');

const tonic = (key: string) => key.replace('-', '');

/** How a chord on this pitch is usually spelled: Db major, C# minor. */
export const tonicName = (pc: number, minor: boolean): string =>
  tonic((minor ? MINOR_KEYS : MAJOR_KEYS).find((k) => pitchClass(tonic(k)) === pc)!);

/** The twelve keys a chart in `key` can be moved to, its own spelled as it is. */
export const keysFor = (key: string): string[] =>
  (key.endsWith('-') ? MINOR_KEYS : MAJOR_KEYS).map((k) => (pitchClass(tonic(k)) === pitchClass(tonic(key)) ? key : k));

/** The chart as it is played: in the key it was moved to, if any. */
export function inPlayedKey(chart: Chart): Chart {
  const { playedIn, ...written } = chart;
  if (!playedIn || !chart.key) return written;
  const move = (note: string) => transposeNote(note, tonic(chart.key), tonic(playedIn));
  const bars = chart.bars.map((b) => ({
    ...b,
    chords: b.chords.map((c) => ({ ...c, root: move(c.root), ...(c.bass && { bass: move(c.bass) }) })),
  }));
  return { ...written, key: playedIn, bars };
}

// ---- Playing order ---------------------------------------------------------

/** More bars than any song has: only a chart whose marks go round in circles gets here. */
const MAX_BARS = 2000;

/** The bars in the order they are played, once through: repeats, endings and jumps followed. */
export function playOrder(bars: readonly Bar[]): number[] {
  const order: number[] = [];
  const codas = bars.flatMap((b, i) => (b.coda ? [i] : []));
  const coda = codas.length > 1 ? codas[codas.length - 1] : null;
  const segno = bars.findIndex((b) => b.segno);

  /** Endings of the repeat starting at `start`, as the bars they begin at. */
  const endingsFrom = (start: number) => {
    const found = new Map<number, number>();
    for (let i = start; i < bars.length && (i === start || !bars[i].repeatStart); i++) {
      const n = bars[i].ending;
      if (n != null && !found.has(n)) found.set(n, i);
    }
    return found;
  };

  let start = 0;
  let pass = 1;
  let jump: Jump | null = null;
  /** Back at the jump's ending: the piece stops at the next double bar. */
  let lastEnding = false;

  for (let i = 0; i < bars.length && order.length < MAX_BARS; ) {
    const bar = bars[i];
    if (bar.repeatStart && i !== start) {
      start = i;
      pass = 1;
    }
    const endings = endingsFrom(start);
    const last = Math.max(0, ...endings.keys());
    if (bar.ending != null && endings.get(bar.ending) === i) {
      // After a jump repeats aren't taken again: straight to the last ending, or the one named.
      const named = typeof jump?.to === 'object' ? jump.to.ending : null;
      const want = jump ? (named != null && endings.has(named) ? named : last) : pass;
      const at = endings.get(want);
      if (at != null && at > i) {
        i = at;
        continue;
      }
      if (named === bar.ending) lastEnding = true;
    }

    if (jump?.to === 'coda' && coda != null && i === codas[0] && bar.coda === 'before') {
      jump = { from: jump.from };
      i = coda;
      continue;
    }
    order.push(i);
    if (jump?.to === 'coda' && coda != null && i === codas[0]) {
      jump = { from: jump.from };
      i = coda;
      continue;
    }
    if (jump?.to === 'fine' && bar.fine) break;
    if (lastEnding && bar.double) break;

    if (bar.repeatEnd && !jump) {
      if (pass < Math.max(bar.repeatEnd, last)) {
        pass++;
        i = start;
        continue;
      }
      if (!last) {
        start = i + 1;
        pass = 1;
      }
    }
    if (bar.jump && !jump) {
      jump = bar.jump;
      i = jump.from === 'segno' && segno >= 0 ? segno : 0;
      start = i;
      pass = 1;
      continue;
    }
    i++;
  }
  return order;
}

// ---- What a drill asks -----------------------------------------------------

/** First and last bar to practice, as written. */
export type BarRange = [number, number];

/** One chord to play: where it is written, and the tones asked. */
export interface ChartStep {
  bar: number;
  /** Which of the bar's chords. */
  chord: number;
  tones: string[];
}

/**
 * Once through the chart, chord by chord. A chord held into the next bar is asked
 * once, also from the end of the chart back to its start, and one with none of
 * `parts` in it is left out. With a `range`, only the bars in it, as often as the
 * whole chart plays them.
 */
export function chartSteps(bars: readonly Bar[], parts: readonly ChordPart[], range?: BarRange | null): ChartStep[] {
  const steps: ChartStep[] = [];
  let last: ChartChord | null = null;
  for (const bar of playOrder(bars)) {
    if (range && (bar < range[0] || bar > range[1])) continue;
    bars[bar].chords.forEach((c, chord) => {
      if (last && sameChord(last, c)) return;
      last = c;
      const tones = (chordTones(c.quality) ?? []).filter((t) => parts.includes(t.part)).map((t) => t.interval);
      if (tones.length) steps.push({ bar, chord, tones });
    });
  }
  const at = (s: ChartStep) => bars[s.bar].chords[s.chord];
  if (steps.length > 1 && sameChord(at(steps[0]), at(steps[steps.length - 1]))) steps.pop();
  return steps;
}

/** The chart's sections, in order: their names and bars. Bars before the first name are in none. */
export function sections(bars: readonly Bar[]): { name: string; range: BarRange }[] {
  const starts = bars.flatMap((b, i) => (b.section ? [i] : []));
  return starts.map((from, n) => ({ name: bars[from].section!, range: [from, (starts[n + 1] ?? bars.length) - 1] }));
}

// ---- Editing ---------------------------------------------------------------

/** Section names a chart can have: iReal Pro's. */
export const SECTION_NAMES = [ai('Intro'), ai('Verse'), 'A', 'B', 'C', 'D'];

/** The most chords a bar can hold. */
export const MAX_CHORDS = 4;

export const isBlank = (b: Bar) => !b.chords.length && !b.noChord && !b.same;

/**
 * Repeat signs after a change: each holds the chords of the bar it repeats, as
 * that bar is now. One left with no bar to repeat becomes a plain bar.
 */
export function refill(bars: readonly Bar[]): Bar[] {
  const out: Bar[] = [];
  for (const b of bars) {
    const from = b.same ? out[out.length - b.same] : undefined;
    const { same, ...plain } = b;
    if (!same) out.push(b);
    else if (from?.chords.length) out.push({ ...plain, same, chords: from.chords });
    else out.push(plain);
  }
  return out;
}

/** Without the blank bars at its end. */
export function trimmed(bars: readonly Bar[]): Bar[] {
  let end = bars.length;
  while (end && isBlank(bars[end - 1])) end--;
  return bars.slice(0, end);
}
