import { describe, expect, it } from 'vitest';
import { KEYS, chartSteps, chordTones, inPlayedKey, keysFor, playOrder, refill, sections, trimmed, type Bar } from '../shared/chart';
import { qualityName, readIReal } from '../shared/ireal';
import { isInterval, mod12, pitchClass, transposeNote } from '../shared/theory';

const tones = (q: string) => chordTones(q)?.map((t) => t.interval).join(' ');

/** A made-up song, scrambled as iReal Pro does it: two blocks of 50 characters, then the rest as it is. */
const swap = (b: string) => {
  const c = [...b];
  for (let i = 0; i < 24; i++) if (i < 5 || i > 9) [c[i], c[49 - i]] = [c[49 - i], c[i]];
  return c.join('');
};
function scramble(music: string): string {
  let out = '';
  for (; music.length > 51; music = music.slice(50)) out += swap(music.slice(0, 50));
  return '1r34LbKcu7' + out + music;
}
const song = (title: string, music: string, key = 'Bb') => `${title}=Doe Jane==Medium Swing=${key}==${scramble(music)}==0=0`;
const link = (...songs: string[]) => `irealb://${encodeURIComponent(songs.join('==='))}`;
const read = (music: string) => readIReal(link(song('Test', music)))[0].bars;
/** Bars as short text: "Cm7 F7", "%". */
const text = (bars: Bar[]) => bars.map((b) => (b.same ? '%' : b.chords.map((c) => c.root + c.quality + (c.bass ? `/${c.bass}` : '')).join(' ')));

describe('chord tones', () => {
  it('reads the usual qualities', () => {
    expect(tones('')).toBe('1 3 5');
    expect(tones('maj7')).toBe('1 3 5 7');
    expect(tones('m7b5')).toBe('1 b3 b5 b7');
    expect(tones('dim7')).toBe('1 b3 b5 bb7');
    expect(tones('m(maj7)')).toBe('1 b3 5 7');
    expect(tones('7sus')).toBe('1 4 5 b7');
    expect(tones('7alt')).toBe('1 3 #5 b7 #9');
    expect(tones('13b9')).toBe('1 3 5 b7 b9 13');
    expect(tones('69')).toBe('1 3 5 6 9');
    expect(chordTones('xyz')).toBeNull();
  });

  it('reads every quality iReal Pro has, to intervals the app knows', () => {
    const all =
      ',5,2,add9,+,o,h,sus,^,-,^7,-7,7,7sus,h7,o7,^9,^13,6,69,^7#11,^9#11,^7#5,-6,-69,-^7,-^9,-9,-11,-7b5,h9,-b6,-#5,9,7b9,7#9,7#11,7b5,7#5,9#11,9b5,9#5,7b13,7#9#5,7#9b5,7#9#11,7b9#11,7b9b5,7b9#5,7b9#9,7b9b13,7alt,13,13#11,13b9,13#9,7b9sus,7susadd3,9sus,13sus,7b13sus,11';
    for (const q of all.split(',')) {
      const got = chordTones(qualityName(q));
      expect(got, q).not.toBeNull();
      expect(got!.every((t) => isInterval(t.interval)), q).toBe(true);
    }
  });
});

describe('transposing', () => {
  it('spells notes for the new key', () => {
    const move = (notes: string, from: string, to: string) => notes.split(' ').map((n) => transposeNote(n, from, to)).join(' ');
    expect(move('C F Bb F# B', 'C', 'Eb')).toBe('Eb Ab Db A D');
    expect(move('Bb Eb F E', 'Bb', 'Gb')).toBe('Gb Cb Db C');
    expect(move('C F G Eb Bb', 'C', 'C#')).toBe('C# F# G# E B');
    expect(move('D G A C#', 'D', 'E')).toBe('E A B D#');
    expect(move('F# C#', 'C', 'B')).toBe('E# B#');
    expect(move('F#', 'C', 'C#')).toBe('G'); // not F##
    expect(move('Gb Db', 'C', 'Db')).toBe('G D'); // not Abb and Ebb
  });

  it('moves every note by the same distance, with one sharp or flat at most', () => {
    const notes = [...'ABCDEFG'].flatMap((l) => [l, `${l}b`, `${l}#`]);
    for (const from of KEYS) {
      for (const to of keysFor(from)) {
        const [a, b] = [from, to].map((k) => k.replace('-', ''));
        for (const n of notes) {
          const got = transposeNote(n, a, b);
          expect(got).toMatch(/^[A-G][b#]?$/);
          expect(mod12(pitchClass(got) - pitchClass(n)), `${n} from ${a} to ${b}`).toBe(mod12(pitchClass(b) - pitchClass(a)));
        }
      }
    }
  });

  it('offers twelve keys, its own spelled as it is', () => {
    expect(keysFor('Eb')).toHaveLength(12);
    expect(keysFor('F#')).toContain('F#');
    expect(keysFor('F#')).not.toContain('Gb');
    expect(keysFor('Ab-')).toContain('Ab-');
    expect(keysFor('A-').every((k) => k.endsWith('-'))).toBe(true);
  });

  it('moves chords and slash notes, and leaves the chart as written', () => {
    const chart = { id: '1', title: 'T', composer: '', key: 'C-', bars: [{ section: 'A', chords: [{ root: 'C', quality: 'm7', bass: 'Bb' }] }] };
    expect(inPlayedKey(chart)).toEqual(chart);
    const moved = inPlayedKey({ ...chart, playedIn: 'E-' });
    expect(moved).toEqual({ ...chart, key: 'E-', bars: [{ section: 'A', chords: [{ root: 'E', quality: 'm7', bass: 'D' }] }] });
    expect(chart.bars[0].chords[0].root).toBe('C');
  });
});

describe('iReal Pro import', () => {
  const FORM = '{*AT44F-7 Bb7LZEb^7XyQ|C-7(F7) F7LZN1Bb^7XyQKcl  }        LZN2Bb6XyQ][*BD-7b5XyQ|G7b9XyQ| r|XyQ|C-7/BbXyQ|W/AXyQZ ';

  it('unscrambles a link, wherever it is in the text', () => {
    const l = link(song("Don't Stop", FORM));
    for (const t of [l, `see ${l} thanks`, `<p><a href="${l}">Don't Stop</a> <b>50% off</b></p>`]) {
      const [c, ...more] = readIReal(t);
      expect(more).toEqual([]);
      expect(c).toMatchObject({ title: "Don't Stop", composer: 'Doe Jane', key: 'Bb' });
      expect(text(c.bars).slice(0, 5)).toEqual(['Fm7 Bb7', 'Ebmaj7', 'Cm7 F7', 'Bbmaj7', '%']);
      expect(text(c.bars).slice(5)).toEqual(['Bb6', 'Dm7b5', 'G7b9', '%', '%', 'Cm7/Bb', 'Cm7/A']);
    }
  });

  it('reads playlists, songs with blank fields and the older plain links', () => {
    const list = link(song('One', 'T44C^7XyQZ'), 'Two===Bossa=A-==' + scramble('T44A-7XyQZ') + '==0=0', 'My list');
    expect(readIReal(list).map((c) => [c.title, c.composer, c.key, c.playlists])).toEqual([
      ['One', 'Doe Jane', 'Bb', ['My list']],
      ['Two', '', 'A-', ['My list']],
    ]);
    const plain = `irealbook://${encodeURIComponent('Three=Doe Jane=Swing=C=n=T44C^7   |D-7 G7 Z')}`;
    expect(text(readIReal(plain)[0].bars)).toEqual(['Cmaj7', 'Dm7 G7']);
    expect(readIReal(`${plain}${encodeURIComponent('=Old list')}`)[0].playlists).toEqual(['Old list']);
    // A song on its own is in no playlist.
    for (const l of [plain, link(song('One', 'T44C^7XyQZ'))]) expect(readIReal(l)[0]).not.toHaveProperty('playlists');
  });

  it('finds nothing in text without a chart', () => {
    for (const t of ['', 'hello', 'irealb://', 'irealb://%E0%A4%A', 'irealb://search?All%20Of%20Me']) expect(readIReal(t)).toEqual([]);
  });

  it('leaves out chords in brackets, comments and spaces that fill a line', () => {
    const bars = read('T44C^7(E-7)XyQ|<some words>D-7XyQ|XyQXyQ LZG7XyQZ');
    expect(text(bars)).toEqual(['Cmaj7', 'Dm7', 'G7']);
    expect(JSON.stringify(bars)).not.toContain('some words');
  });

  it('reads repeat asShown, two-bar repeats and time signatures inside a song', () => {
    const bars = read('T44C^7XyQ|T34F7XyQ| r|XyQ|T44G7XyQKcl  Z');
    expect(bars.map((b) => b.time)).toEqual(['4/4', '3/4', undefined, undefined, '4/4', undefined]);
    expect(bars.map((b) => b.chords[0].root).join('')).toBe('CFCFGG');
  });
});

describe('playing order', () => {
  const order = (music: string) => playOrder(read(music)).join(' ');

  it('takes first and second endings', () => {
    expect(order('{C  |N1D  }N2E  ][F  Z')).toBe('0 1 0 2 3');
  });

  it('repeats, a set number of times', () => {
    expect(order('{C  |D  }E  Z')).toBe('0 1 0 1 2');
    expect(order('{C  |<3x>D  }E  Z')).toBe('0 1 0 1 0 1 2');
  });

  it('goes back to the start, with the last ending, to Fine', () => {
    expect(order('{C  |N1D  }N2E <Fine> ][F  |<D.C. al Fine>G  Z')).toBe('0 1 0 2 3 4 0 2');
  });

  it('goes back to an ending by its number', () => {
    expect(order('{C  |N1D  }N2E  ][F <D.C. al 2nd ending> Z')).toBe('0 1 0 2 3 0 2');
  });

  it('goes to the coda, from the start or the segno', () => {
    expect(order('[C  |D  Q|E <D.C. al Coda> ][QF  Z')).toBe('0 1 2 0 1 3');
    expect(order('[C  |SD  Q|E <D.S. al Coda> ][QF  Z')).toBe('0 1 2 1 3');
  });

  it('always ends', () => {
    expect(playOrder([{ chords: [], repeatEnd: 9999, repeatStart: true }]).length).toBeLessThanOrEqual(2000);
  });
});

describe('what a chart drill asks', () => {
  it('asks a held chord once, and leaves out chords without the parts chosen', () => {
    const bars = read('T44C^7XyQKcl  |A7b9XyQ|D-7XyQ|C^7XyQZ');
    expect(chartSteps(bars, ['1', '3', '5', '7', 'ext']).map((s) => s.bar)).toEqual([0, 2, 3]); // the last C runs into the first
    expect(chartSteps(bars, ['ext'])).toEqual([{ bar: 2, chord: 0, tones: ['b9'] }]);
    expect(chartSteps(bars, ['3', '7'])[0].tones).toEqual(['3', '7']);
  });
});

describe('picking bars', () => {
  const bars = read('*A{C^7XyQ|A7XyQ|N1D-7XyQ}        N2G7XyQ][*BE-7XyQ|A7XyQZ');

  it('knows the sections and their bars', () => {
    expect(sections(bars)).toEqual([
      { name: 'A', range: [0, 3] },
      { name: 'B', range: [4, 5] },
    ]);
  });

  it('asks only those, as often as the chart plays them', () => {
    const asked = (range: [number, number] | null) => chartSteps(bars, ['1'], range).map((s) => s.bar);
    expect(asked(null)).toEqual([0, 1, 2, 0, 1, 3, 4, 5]);
    expect(asked([4, 5])).toEqual([4, 5]);
    expect(asked([1, 2])).toEqual([1, 2]); // the A7 it comes back to runs into the first
    expect(asked([3, 3])).toEqual([3]);
  });
});

describe('editing', () => {
  const c = (root: string): Bar => ({ chords: [{ root, quality: '' }] });

  it('keeps repeat signs the same as the bar they repeat', () => {
    const bars = refill([c('D'), { ...c('C'), same: 1 }, { ...c('C'), same: 1, section: 'B' }]);
    expect(bars.map((b) => b.chords[0].root).join('')).toBe('DDD');
    expect(bars[2]).toMatchObject({ same: 1, section: 'B' });
    expect(refill([c('C'), c('D'), { ...c('X'), same: 2 }, { ...c('X'), same: 2 }]).map((b) => b.chords[0].root).join('')).toBe('CDCD');
  });

  it('makes a repeat sign with nothing to repeat a plain bar', () => {
    expect(refill([{ ...c('C'), same: 1 }])).toEqual([c('C')]);
    expect(refill([{ chords: [] }, { ...c('C'), same: 1 }])[1].same).toBeUndefined();
  });

  it('drops blank bars from the end only', () => {
    expect(trimmed([{ chords: [] }, c('C'), { chords: [], noChord: true }, { chords: [] }])).toHaveLength(3);
    expect(trimmed([{ chords: [] }])).toEqual([]);
  });
});
