// Reads the charts in iReal Pro links: irealb://, what the app and its forum share
// (its bars scrambled), and irealbook://, the older plain form. Links are found in
// whatever is pasted: a link, a whole forum post, or an exported page's source.
//
// irealb:// isn't documented. Its scrambling was worked out by Stephen Irons
// (github.com/ironss/accompaniser), and unscramble() follows Florin Alexandrescu's
// version of it (github.com/pianosnake/ireal-reader, MIT License).
//
// Only titles, composers, keys, chords and playlist names are kept: comments written on a chart can
// hold lyrics, so all but the ones that say what to play next are dropped.

import { SECTION_NAMES, chordTones, type Bar, type Chart, type ChartChord, type Jump } from './chart';

export type ImportedChart = Omit<Chart, 'id'>;

/** Every chart in `text`, in order. One that can't be read is left out. */
export function readIReal(text: string): ImportedChart[] {
  const charts: ImportedChart[] = [];
  for (const m of text.matchAll(/ireal(b|book):\/\/([^"\r\n]*)/g)) {
    // Encoded, a link has no spaces or angle brackets in it, so one ends it.
    const link = m[2].includes('%') ? m[2].split(/[\s<>]/)[0] : m[2];
    let data: string;
    try {
      data = decodeURIComponent(link.replace(/&amp;/g, '&'));
    } catch {
      continue;
    }
    const { songs, playlist } = m[1] === 'b' ? scrambledSongs(data) : plainSongs(data);
    for (const c of songs) if (c.bars.some((b) => b.chords.length)) charts.push(playlist ? { ...c, playlists: [playlist] } : c);
  }
  return charts;
}

const MUSIC = '1r34LbKcu7';

/** The songs in a link, and the playlist's name if it is one. */
interface Songs {
  songs: ImportedChart[];
  playlist: string;
}

/** Songs, then a playlist's name, with === between them: title=composer=(blank)=style=key=transpose=music=... */
function scrambledSongs(data: string): Songs {
  const songs: ImportedChart[] = [];
  let head = '';
  for (const part of data.split('===')) {
    head += part;
    const at = head.indexOf(MUSIC);
    if (at < 0) {
      head += '==='; // blank fields in a song's head, not the end of one
      continue;
    }
    const [title, composer = '', ...rest] = head.slice(0, at).split('=');
    const music = unscramble(head.slice(at + MUSIC.length).split('=')[0]);
    songs.push({ title: title.trim(), composer: composer.trim(), key: keyIn(rest), bars: readBars(music) });
    head = '';
  }
  // What follows the last song is the name, unless it is more fields.
  const rest = head.replace(/(===)+$/, '').trim();
  return { songs, playlist: rest.includes('=') ? '' : rest };
}

/** Six fields a song, then a playlist's name: title=composer=style=key=n=chords. */
function plainSongs(data: string): Songs {
  const f = data.split('=');
  const songs: ImportedChart[] = [];
  for (let i = 0; i + 5 < f.length; i += 6) {
    songs.push({ title: f[i].trim(), composer: f[i + 1].trim(), key: keyIn([f[i + 3]]), bars: readBars(f[i + 5]) });
  }
  return { songs, playlist: f.length % 6 === 1 ? f[f.length - 1].trim() : '' };
}

const keyIn = (fields: string[]) => fields.find((x) => /^[A-G][b#]?-?$/.test(x)) ?? '';

/** Blocks of 50 characters, some of them swapped end for end; the last block, if short, is as it was. */
function unscramble(s: string): string {
  let out = '';
  while (s.length > 50) {
    const block = s.slice(0, 50);
    s = s.slice(50);
    out += s.length < 2 ? block : swapBlock(block);
  }
  return out + s;
}

function swapBlock(block: string): string {
  const c = [...block];
  for (let i = 0; i < 24; i++) {
    if (i >= 5 && i < 10) continue;
    [c[i], c[49 - i]] = [c[49 - i], c[i]];
  }
  return c.join('');
}

/** iReal Pro's chord names as this app shows them. */
export function qualityName(q: string): string {
  return q
    .replace(/^-\^(?=\d|$)(\d*)/, (_, n) => `m(maj${n || 7})`)
    .replace(/^\^(?!\d)/, 'maj7')
    .replace(/^\^/, 'maj')
    .replace(/^-/, 'm')
    .replace(/^h9/, 'm9b5')
    .replace(/^h7?/, 'm7b5')
    .replace(/^o/, 'dim')
    .replace(/^\+/, 'aug');
}

const CHORD = /^([A-GW])([b#]?)(\*[^*|[\]{}]*\*|(?:sus|add|alt|[-^ho+#b\d])*)(?:\/([A-G][b#]?))?/;

/** What a comment says to play next, if anything. */
function readComment(text: string, bar: Bar) {
  const s = text.replace(/^\*\d\d/, '').trim().toLowerCase();
  const go = /^d\.?\s?([cs])\.?(?:\s+al\s+(?:(fine|coda)|(\d)))?/.exec(s);
  if (go) {
    const jump: Jump = { from: go[1] === 'c' ? 'start' : 'segno' };
    if (go[2]) jump.to = go[2] as 'fine' | 'coda';
    else if (go[3]) jump.to = { ending: Number(go[3]) };
    bar.jump = jump;
  } else if (s === 'fine') bar.fine = true;
  else {
    const times = /^(\d+)\s?x$/.exec(s);
    if (times) bar.repeatEnd = Number(times[1]); // which bar ends the repeat is settled in readBars
  }
}

/** The chart as drawn: a line of cells, each a chord, a sign or a space, with bar lines between. */
function readBars(music: string): Bar[] {
  let s = music.replace(/XyQ/g, '   ').replace(/LZ/g, ' |').replace(/Kcl/g, '| x');
  const bars: Bar[] = [];
  let bar: Bar = { chords: [] };
  /** The bar has something to play or to show, not only spaces that fill out a line. */
  let used = false;
  /** Bars still to fill in after a two-bar repeat sign. */
  let twoBar = false;
  let times: number | undefined;
  let last: ChartChord | null = null;

  const copyOf = (back: 1 | 2) => bars[bars.length - back]?.chords ?? [];
  const close = () => {
    if (!used && twoBar && bars.length >= 2) {
      Object.assign(bar, { chords: copyOf(2), same: 2 });
      twoBar = false;
      used = true;
    }
    if (!used) return; // its marks stay for the next bar
    bars.push(bar);
    bar = { chords: [] };
    used = false;
  };
  /** The bar a line that has just been read ends. */
  const ended = () => bars[bars.length - 1] as Bar | undefined;

  while (s) {
    let m: RegExpExecArray | null;
    let n = 1;
    if ((m = CHORD.exec(s))) {
      n = m[0].length;
      const [, letter, acc, raw, bass] = m;
      const quality = qualityName(raw.replace(/\*/g, ''));
      // W: the chord before it again, over another bass note.
      const chord: ChartChord | null = letter === 'W' ? last && { root: last.root, quality: last.quality } : { root: letter + acc, quality };
      if (chord && chordTones(chord.quality)) {
        last = { ...chord, ...(bass && { bass }) };
        bar.chords.push(last);
      }
      used = true;
    } else if ((m = /^<([^>]*)>/.exec(s))) {
      n = m[0].length;
      readComment(m[1], bar);
      times = bar.repeatEnd ?? times;
      delete bar.repeatEnd;
    } else if ((m = /^\([^)]*\)/.exec(s))) {
      n = m[0].length; // another chord that could be played instead
    } else if ((m = /^\*(\w)/.exec(s))) {
      n = m[0].length;
      bar.section = m[1] === 'i' ? SECTION_NAMES[0] : m[1] === 'v' ? SECTION_NAMES[1] : m[1];
    } else if ((m = /^T(\d)(\d)/.exec(s))) {
      n = m[0].length;
      bar.time = m[0] === 'T12' ? '12/8' : `${m[1]}/${m[2]}`;
    } else if ((m = /^N(\d)/.exec(s))) {
      n = m[0].length;
      if (m[1] !== '0') bar.ending = Number(m[1]);
    } else {
      switch (s[0]) {
        case '|':
        case '[':
          close();
          break;
        case '{':
          close();
          bar.repeatStart = true;
          break;
        case '}': {
          close();
          const end = ended();
          if (end) end.repeatEnd = times ?? 2;
          times = undefined;
          break;
        }
        case ']':
        case 'Z': {
          close();
          const end = ended();
          if (end) end.double = true;
          break;
        }
        case 'S':
          bar.segno = true;
          break;
        case 'Q':
          bar.coda = used ? 'after' : 'before';
          break;
        case 'x':
          if (bars.length) {
            Object.assign(bar, { chords: copyOf(1), same: 1 });
            used = true;
          }
          break;
        case 'r':
          if (bars.length >= 2) {
            Object.assign(bar, { chords: copyOf(2), same: 2 });
            twoBar = used = true;
          }
          break;
        case 'n':
          bar.noChord = true;
          used = true;
          break;
        case 'p':
          // Slashes hold the chord before: a bar of nothing else is that chord still.
          if (!bar.chords.length && last && !bar.noChord) bar.chords = [last];
          used = true;
          break;
        // Small and normal type (s, l), a held note (f), an ending (U, E), spacing: only looks.
      }
    }
    s = s.slice(n);
  }
  close();
  // Marks left after the last bar (a Fine or D.C. past its line) belong to it.
  const end = ended();
  if (end) for (const k of ['fine', 'jump'] as const) if (bar[k] && !end[k]) Object.assign(end, { [k]: bar[k] });
  return bars;
}
