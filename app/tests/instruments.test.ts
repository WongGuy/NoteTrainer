import { describe, expect, it } from 'vitest';
import {
  BASS_TUNING,
  INSTRUMENTS,
  activeInstrument,
  isInstrumentList,
  playedInstruments,
  stringNames,
} from '../shared/instruments';
import { STANDARD_TUNING, cellForMidi, drillPitchClasses, isFretBox, pitchAt, shiftBox, stepToward, validBox, type FretBox } from '../shared/fretboard';
import { DEFAULT_INTERVALS, DEFAULT_SYNCED, defaultFretboard, fretCount, instrumentPatch, instrumentSettings, isFretboardConfig } from '../shared/types';
import { DrillEngine } from '../web/src/lib/drill';
import type { AttemptRecord, SegmentRecord } from '../shared/types';

const box = (loString: number, hiString: number, loFret: number, hiFret: number): FretBox => ({ loString, hiString, loFret, hiFret });

describe('played instruments', () => {
  it('defaults to both', () => {
    expect(playedInstruments(undefined)).toEqual(['guitar', 'bass']);
    expect(playedInstruments([])).toEqual(['guitar', 'bass']);
    expect(playedInstruments(['banjo'])).toEqual(['guitar', 'bass']);
  });

  it('keeps a saved choice, in a fixed order', () => {
    expect(playedInstruments(['bass'])).toEqual(['bass']);
    expect(playedInstruments(['bass', 'guitar'])).toEqual(['guitar', 'bass']);
  });

  it('rejects repeats and empty lists', () => {
    expect(isInstrumentList(['bass', 'bass'])).toBe(false);
    expect(isInstrumentList([])).toBe(false);
    expect(isInstrumentList(['guitar'])).toBe(true);
  });

  it('uses the saved instrument only while it is played', () => {
    expect(activeInstrument('bass', ['guitar', 'bass'])).toBe('bass');
    expect(activeInstrument('bass', ['guitar'])).toBe('guitar');
    expect(activeInstrument(undefined, ['bass'])).toBe('bass');
    expect(activeInstrument(undefined, ['guitar', 'bass'])).toBe('guitar');
  });
});

describe('bass geometry', () => {
  const B = BASS_TUNING;

  it('numbers strings from G (1) down to E (4)', () => {
    expect(pitchAt(4, 0, B)).toBe(28); // E1
    expect(pitchAt(1, 0, B)).toBe(43); // G2
    expect(pitchAt(3, 5, B)).toBe(38); // A string 5th fret = D2
  });

  it('names strings as players write them', () => {
    expect(stringNames(STANDARD_TUNING)).toEqual(['e', 'B', 'G', 'D', 'A', 'E']);
    expect(stringNames(B)).toEqual(['G', 'D', 'A', 'E']);
  });

  it('allows five frets on every string (all fourths), not six', () => {
    expect(validBox(box(1, 4, 0, 4), B)).toBe(true);
    expect(validBox(box(1, 4, 0, 5), B)).toBe(false); // E string 5 = open A
    // The same box on guitar's top four strings repeats B3 (G string 4, open B).
    expect(validBox(box(1, 4, 0, 4), STANDARD_TUNING)).toBe(false);
    expect(validBox(box(1, 5, 0, 4), B)).toBe(false); // no 5th string
  });

  it('moves and grows the box within four strings', () => {
    const d = INSTRUMENTS.bass.defaultBox;
    expect(validBox(d, B)).toBe(true);
    expect(shiftBox(d, 3, 0, B)).toEqual(d); // already spans every string
    expect(stepToward(d, { ...d, hiFret: 12 }, B)).toEqual(d); // already as wide as it can be
    expect(drillPitchClasses({ ...d, hiFret: 8 }, 'all', B)).toHaveLength(11); // four frets miss one note
  });

  it('finds the square for a pitch on the bass, not the guitar', () => {
    expect(cellForMidi(INSTRUMENTS.bass.defaultBox, 33, B)).toEqual({ string: 4, fret: 5, midi: 33 }); // A1
    expect(cellForMidi(INSTRUMENTS.bass.defaultBox, 45, B)).toEqual({ string: 2, fret: 7, midi: 45 }); // A2
    expect(cellForMidi(INSTRUMENTS.bass.defaultBox, 53, B)).toBeNull(); // F3: above the box (G string 9 = E3)
    expect(drillPitchClasses(INSTRUMENTS.bass.defaultBox, 'all', B)).toHaveLength(12);
  });

  it('checks a saved bass board against the bass', () => {
    const cfg = { ...defaultFretboard('bass'), box: box(1, 4, 0, 4) };
    expect(isFretboardConfig(cfg, B)).toBe(true);
    expect(isFretboardConfig(cfg)).toBe(false);
    expect(isFretBox(box(1, 4, 0, 4), B)).toBe(true);
    expect(fretCount(cfg, 'bass')).toBe(INSTRUMENTS.bass.defaultFrets);
  });
});

describe('per-instrument settings', () => {
  it('keeps guitar at the top level and bass under `bass`', () => {
    const s = DEFAULT_SYNCED;
    expect(instrumentSettings(s, 'guitar')).toEqual({ fretboard: s.fretboard });
    expect(instrumentSettings(s, 'bass').fretboard.box).toEqual({ loString: 4, hiString: 4, loFret: 0, hiFret: 11 }); // 12x1 on low E

    const intervals = { ...DEFAULT_INTERVALS, fret: 7 };
    expect(instrumentPatch(s, 'guitar', { intervals })).toEqual({ intervals });
    const bass = instrumentPatch(s, 'bass', { intervals }).bass!;
    expect(bass.intervals).toEqual(intervals);
    expect(bass.fretboard).toEqual(defaultFretboard('bass'));
  });
});

describe('drill records', () => {
  it('stamp the instrument, and a switch starts a new segment', () => {
    const attempts: AttemptRecord[] = [];
    const segments: SegmentRecord[] = [];
    let n = 0;
    const e = new DrillEngine(
      { roots: ['C'], intervals: ['1'] },
      {
        source: 'browser',
        mode: 'fretboard',
        rng: () => 0.5,
        newId: () => `id-${String(++n).padStart(6, '0')}`,
        onAttempt: (a) => attempts.push(a),
        onSegment: (s) => segments.push(s),
      },
    );
    e.start(0);
    e.onNote(60, 100, 100);
    e.setInstrument('bass');
    e.setInstrument('bass'); // no-op
    e.onNote(36, 200, 200);
    expect(attempts.map((a) => a.instrument)).toEqual(['guitar', 'bass']);
    expect(segments.map((s) => s.instrument)).toEqual(['guitar', 'bass']);
    expect(attempts[1].segmentId).toBe(segments[1].id);
  });
});
