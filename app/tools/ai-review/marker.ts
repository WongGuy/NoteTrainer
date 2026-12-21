// In the preview, every ai() text ends in an invisible tag holding its id, so
// the page can tell where each text ended up, whatever it was joined with. The
// tag is taken out again before anything is drawn (see preview/runtime.ts).

const START = '\u2064';
const DIGITS = ['\u2060', '\u2061', '\u2062', '\u2063'];
const TAG = new RegExp(`${START}([${DIGITS.join('')}]{16})`, 'g');

/** `id`: 8 hex digits. */
export function tag(id: string): string {
  let out = START;
  for (const c of id) {
    const v = parseInt(c, 16);
    out += DIGITS[v >> 2] + DIGITS[v & 3];
  }
  return out;
}

export const isTagged = (s: string) => s.includes(START);

/** The text without its tags, and where each tagged text ended. */
export function untag(s: string): { text: string; ends: { id: string; end: number }[] } {
  const ends: { id: string; end: number }[] = [];
  let text = '';
  let last = 0;
  for (const m of s.matchAll(TAG)) {
    text += s.slice(last, m.index);
    last = m.index + m[0].length;
    let id = '';
    for (let i = 0; i < 16; i += 2) id += (DIGITS.indexOf(m[1][i]) * 4 + DIGITS.indexOf(m[1][i + 1])).toString(16);
    ends.push({ id, end: text.length });
  }
  return { text: text + s.slice(last), ends };
}
