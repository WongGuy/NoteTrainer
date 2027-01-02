import { describe, expect, it } from 'vitest';
import { INTERVALS, KEY_PAIRS, ROOTS, SCALES, drillRoot, midiName, pcName, pitchClass, scaleRoots, asShown, spellInterval, targetPc } from '../shared/theory';
import { median, rangeStart } from '../shared/stats';

describe('theory', () => {
  it('has the same choices as the old app', () => {
    expect(ROOTS).toHaveLength(17);
    expect(INTERVALS).toHaveLength(24);
  });

  it('spells intervals correctly', () => {
    expect(spellInterval('Db', '3')).toBe('F');
    expect(spellInterval('C#', 'b3')).toBe('E');
    expect(spellInterval('Gb', '4')).toBe('Cb');
    expect(spellInterval('C', 'bb7')).toBe('Bbb');
    expect(spellInterval('G#', '7')).toBe('Fx');
    expect(spellInterval('A', '13')).toBe('F#');
    expect(spellInterval('E', '#11')).toBe('A#');
  });

  it('pairs each major key with its relative minor', () => {
    expect(KEY_PAIRS).toHaveLength(12);
    const label = (k: (typeof KEY_PAIRS)[number]) => `${k.major}|${k.minor}`;
    expect(KEY_PAIRS.map(label)).toEqual([
      'C|A', 'G|E', 'D|B', 'A|F#', 'E|C#', 'B|G#', 'F#|D#', 'Db|Bb', 'Ab|F', 'Eb|C', 'Bb|G', 'F|D',
    ]);
    for (const k of KEY_PAIRS) {
      expect(k.roots).toHaveLength(7);
      expect(scaleRoots(k.minor, SCALES.minor)).toEqual(k.roots);
    }
    expect(KEY_PAIRS[0].roots).toEqual(['C', 'D', 'E', 'F', 'G', 'A', 'B']);
    expect(KEY_PAIRS[9].roots).toEqual(['C', 'D', 'Eb', 'F', 'G', 'Ab', 'Bb']);
  });

  it('maps notes that are not drillable roots to the natural with the same pitch', () => {
    expect(drillRoot('Db')).toBe('Db');
    expect(drillRoot('E#')).toBe('F');
    expect(drillRoot('Cb')).toBe('B');
    expect(scaleRoots('F#', SCALES.major)).toEqual(['C#', 'D#', 'F', 'F#', 'G#', 'A#', 'B']);
  });

  it('computes pitch classes', () => {
    expect(pitchClass('Cb')).toBe(11);
    expect(pitchClass('E#')).toBe(5);
    expect(targetPc('Bb', '9')).toBe(0);
    for (const r of ROOTS) for (const i of INTERVALS) expect(pitchClass(spellInterval(r, i.name))).toBe(targetPc(r, i.name));
  });

  it('names notes', () => {
    expect(pcName(1)).toBe('C#/Db');
    expect(midiName(40)).toBe('E2');
    expect(midiName(61)).toBe('C#/Db4');
  });

  it('shows names with ♯, ♭, min and Maj', () => {
    const shown = {
      'C#/Db4': 'C♯/D♭4', Bbb: 'B♭♭', Dbaug: 'D♭aug', Bbm7b5: 'B♭min7♭5', 'Ab7b5b9': 'A♭7♭5♭9', 'F#m7b5/Bb': 'F♯min7♭5/B♭',
      mb6: 'min♭6', bb7: '♭♭7', '3 → b3, + #11': '3 → ♭3, + ♯11', 'C# Eb F': 'C♯ E♭ F',
      B: 'B', Bdim: 'Bdim', 'Bm(maj7)': 'Bmin(Maj7)', mMaj7: 'minMaj7', 'm6/9': 'min6/9', 'm triad': 'min triad', 'maj triad': 'Maj triad', min7: 'min7', Ebmaj7: 'E♭Maj7', 'dim triad': 'dim triad', Absus: 'A♭sus', 'aug triad': 'aug triad',
    };
    for (const [name, is] of Object.entries(shown)) expect(asShown(name)).toBe(is);
    for (const r of ROOTS) for (const i of INTERVALS) expect(pitchClass(asShown(spellInterval(r, i.name)))).toBe(targetPc(r, i.name));
    for (const i of INTERVALS) expect(asShown(i.name)).not.toMatch(/[#b]/);
  });
});

describe('stats', () => {
  it('takes medians', () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });

  it('starts ranges at local midnight', () => {
    // 2026-12-13 10:00 UTC, client at UTC-8 (offset 480): local day starts 08:00 UTC.
    const now = Date.UTC(2026, 11, 13, 10);
    expect(new Date(rangeStart('today', now, 480)).toISOString()).toBe('2026-12-13T08:00:00.000Z');
    expect(new Date(rangeStart('7d', now, 480)).toISOString()).toBe('2026-12-07T08:00:00.000Z');
    expect(rangeStart('all', now, 480)).toBe(0);
  });
});
