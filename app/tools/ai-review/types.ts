// Shared by the server, the preview and the review page.

/** A piece of an ai() text: plain text, or a value put into it (`${...}`). */
export type Part = { text: string } | { name: string; code: string };

/** What Claude found wrong with a text, marked with ai() or not. Kept in concerns.json. */
export interface Concern {
  /** Path from app/. */
  file: string;
  /** The whole text as the source has it now, with its values as {names}. */
  text: string;
  problem: string;
  /** Better wording, with the same {names}. */
  suggestion?: string;
}

/** A text to review: an ai() call in the source, or a plain text with a concern. */
export interface Item {
  /** Stays the same while the text and its line do (see scan.ts). */
  id: string;
  /** Path from app/, e.g. web/src/pages/Stats.svelte. */
  file: string;
  line: number;
  /** The text, with its values as {names}. */
  text: string;
  /** Null: the argument isn't a plain string or template, so it can only be accepted or removed. */
  parts: Part[] | null;
  /** The markup attribute or component prop it sits in, if any. */
  attr: string | null;
  /** The named function around it, if any. */
  fn: string | null;
  /** How many calls have the same file, line text and argument (told apart by order only). */
  twins: number;
  concern: Pick<Concern, 'problem' | 'suggestion'> | null;
  /** The source around it; `at` is the index of its line. */
  context: { from: number; lines: string[]; at: number };
}

export type Action = 'accept' | 'remove' | 'rewrite';

export interface Decision {
  action: Action;
  /** The new text, for a rewrite: values as {names}. */
  text?: string;
  /** `twins` of the item when decided: a different count now means it may be another call. */
  twins: number;
}
export type Decisions = Record<string, Decision>;

export interface State {
  items: Item[];
  decisions: Decisions;
  /** Files that could not be read, with why. */
  problems: string[];
}

export interface ApplyResult extends State {
  applied: number;
}

/** A chord shape marked with aiShape(). */
export interface ShapeItem {
  /** As in the app (ChordShape.id). */
  id: string;
  /** As the source has them, on a C root: "x 3 5 5 5 x". */
  frets: string;
  line: number;
}
export type ShapeAction = 'accept' | 'remove';
/** By shape id. */
export type ShapeDecisions = Record<string, ShapeAction>;

export interface ShapeState {
  items: ShapeItem[];
  decisions: ShapeDecisions;
}

export interface ShapeApplyResult extends ShapeState {
  applied: number;
}

/** The text with its values as {names}, or null when a name in it isn't one of the item's. */
export function partsOf(text: string, item: Pick<Item, 'parts'>): Part[] | null {
  const values = new Map((item.parts ?? []).flatMap((p) => ('name' in p ? [[p.name, p] as const] : [])));
  const out: Part[] = [];
  let last = 0;
  for (const m of text.matchAll(/\{([^{}]*)\}/g)) {
    const value = values.get(m[1]);
    if (!value) return null;
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    out.push(value);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

export const showParts = (parts: Part[]) => parts.map((p) => ('text' in p ? p.text : `{${p.name}}`)).join('');
