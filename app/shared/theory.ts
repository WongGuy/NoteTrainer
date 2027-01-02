// Note names, intervals and spelling. Shared by the web app and the Worker.

/** The 17 root spellings you can drill (C# and Db are separate targets). */
export const ROOTS = [
  'C', 'C#', 'Db', 'D', 'D#', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'G#', 'Ab', 'A', 'A#', 'Bb', 'B',
] as const;
export type Root = (typeof ROOTS)[number];

export interface IntervalDef {
  name: string;
  semitones: number;
  /** Scale degree (1..13), used for spelling the resulting note. */
  degree: number;
}

/** Interval choices, in the fixed order tones are asked for. */
export const INTERVALS: readonly IntervalDef[] = [
  ['1', 0], ['b2', 1], ['2', 2], ['#2', 3], ['b3', 3], ['3', 4], ['4', 5], ['#4', 6],
  ['b5', 6], ['5', 7], ['#5', 8], ['b6', 8], ['6', 9], ['bb7', 9], ['b7', 10], ['7', 11],
  ['8', 12], ['b9', 13], ['9', 14], ['#9', 15], ['11', 17], ['#11', 18], ['b13', 20], ['13', 21],
].map(([name, semitones]) => ({
  name: name as string,
  semitones: semitones as number,
  degree: parseInt(String(name).replace(/[#b]/g, ''), 10),
}));

export const INTERVAL_NAMES = INTERVALS.map((i) => i.name);
const INTERVAL_BY_NAME = new Map(INTERVALS.map((i) => [i.name, i]));

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];

export const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

export function mod12(n: number): number {
  return ((n % 12) + 12) % 12;
}

export function isRoot(s: unknown): s is Root {
  return typeof s === 'string' && (ROOTS as readonly string[]).includes(s);
}

export function isInterval(s: unknown): s is string {
  return typeof s === 'string' && INTERVAL_BY_NAME.has(s);
}

export function interval(name: string): IntervalDef {
  const i = INTERVAL_BY_NAME.get(name);
  if (!i) throw new Error(`unknown interval ${name}`);
  return i;
}

/**
 * A note, interval or chord name (or several) as shown: "Bbm7b5" -> "B♭min7♭5", "maj7" ->
 * "Maj7". Names are written and saved with #, b, m and maj. Only for names: in other words
 * those can be letters.
 */
export const asShown = (name: string): string =>
  name
    .replace(/(^|[\s/]|[A-G][#b]*)m(?!aj|in)/g, '$1min')
    .replace(/maj(?!or)/g, 'Maj')
    .replace(/#/g, '♯')
    .replace(/([A-G])(bb?)|b(?=b?\d)/g, (_, letter = '', flats = 'b') => letter + '♭'.repeat(flats.length));

/** Pitch class (0 = C) of a spelled note like "Db", "E#", "Fx" or "Bbb", or as shown ("D♭"). */
export function pitchClass(spelled: string): number {
  const letter = LETTERS.indexOf(spelled[0]);
  if (letter < 0) throw new Error(`bad note ${spelled}`);
  let acc = 0;
  for (const ch of spelled.slice(1)) {
    if (ch === '#' || ch === '♯') acc += 1;
    else if (ch === 'x') acc += 2;
    else if (ch === 'b' || ch === '♭') acc -= 1;
    else throw new Error(`bad note ${spelled}`);
  }
  return mod12(LETTER_PC[letter] + acc);
}

/** Pitch class of `root` + `intervalName`. */
export function targetPc(root: string, intervalName: string): number {
  return mod12(pitchClass(root) + interval(intervalName).semitones);
}

/** Correctly spelled note for `root` + `intervalName` (Db + 3 = F, C# + b3 = E, Gb + 4 = Cb). */
export function spellInterval(root: string, intervalName: string): string {
  const iv = interval(intervalName);
  const letterIdx = (LETTERS.indexOf(root[0]) + iv.degree - 1) % 7;
  const pc = targetPc(root, intervalName);
  let diff = mod12(pc - LETTER_PC[letterIdx]);
  if (diff > 6) diff -= 12;
  const acc = diff === 0 ? '' : diff === 1 ? '#' : diff === 2 ? 'x' : diff === -1 ? 'b' : diff === -2 ? 'bb' : '?';
  return LETTERS[letterIdx] + acc;
}

/** Name for a pitch class with no context: "C#/Db" for black keys. */
export function pcName(pc: number): string {
  const s = SHARP_NAMES[mod12(pc)];
  const f = FLAT_NAMES[mod12(pc)];
  return s === f ? s : `${s}/${f}`;
}

/** Nearest note and octave for a MIDI number, e.g. 64 -> "E4". */
export function midiName(midi: number): string {
  const m = Math.round(midi);
  return `${pcName(m)}${Math.floor(m / 12) - 1}`;
}

/** Scale formulas, as intervals from the tonic. */
export const SCALES = {
  major: ['1', '2', '3', '4', '5', '6', '7'],
  minor: ['1', '2', 'b3', '4', '5', 'b6', 'b7'],
} as const;

/**
 * The drillable root for a spelled note: itself when it is one of the 17 roots,
 * otherwise the natural with the same pitch (E# -> F, Cb -> B).
 */
export function drillRoot(spelled: string): Root {
  if (isRoot(spelled)) return spelled;
  const pc = pitchClass(spelled);
  const natural = ROOTS.find((r) => r.length === 1 && pitchClass(r) === pc);
  return natural ?? ROOTS.find((r) => pitchClass(r) === pc)!;
}

/** A note moved as far as `from` is from `to`, letters included: Bb from C to E is D. */
export function transposeNote(note: string, from: string, to: string): string {
  const at = (s: string) => LETTERS.indexOf(s[0]);
  const letter = LETTERS[(at(note) + at(to) - at(from) + 7) % 7];
  const pc = mod12(pitchClass(note) + pitchClass(to) - pitchClass(from));
  const acc = mod12(pc - pitchClass(letter) + 6) - 6;
  // One sharp or flat at most: a double one is written as another note.
  if (Math.abs(acc) > 1) return (acc > 0 ? SHARP_NAMES : FLAT_NAMES)[pc];
  return letter + ['b', '', '#'][acc + 1];
}

/** Drillable roots of a scale, in ROOTS order. */
export function scaleRoots(tonic: string, formula: readonly string[]): Root[] {
  const notes = new Set(formula.map((i) => drillRoot(spellInterval(tonic, i))));
  return ROOTS.filter((r) => notes.has(r));
}

export interface KeyPair {
  major: string;
  minor: string;
  /** The seven notes both scales share, as drillable roots. */
  roots: Root[];
}

/** Each major key with its relative minor (same notes), around the circle of fifths. */
export const KEY_PAIRS: readonly KeyPair[] = ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'Db', 'Ab', 'Eb', 'Bb', 'F'].map(
  (major) => ({ major, minor: spellInterval(major, '6'), roots: scaleRoots(major, SCALES.major) }),
);
