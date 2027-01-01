// What the Shapes view knows: the chord shapes still marked, and the decisions on them.

import { SvelteMap } from 'svelte/reactivity';
import { chordShape, voicing, type Voicing } from '../../../shared/chordShapes';
import { INSTRUMENTS } from '../../../shared/instruments';
import type { ShapeAction, ShapeApplyResult, ShapeItem, ShapeState } from '../types';
import { call, saver, st } from './state.svelte';

export type ShapeFilter = 'todo' | ShapeAction | 'all';

export interface Card extends ShapeItem {
  /** On a C root, at the frets the source has. */
  voicing: Voicing;
}

export const sh = $state({
  cards: [] as Card[],
  id: '',
  /** Decided ones stay in their place: shapes are judged next to each other. */
  filter: 'all' as ShapeFilter,
  applied: null as number | null,
});
export const verdicts = new SvelteMap<string, ShapeAction>();
const unsaved = saver<ShapeAction>('shapes');

export const tuning = INSTRUMENTS.guitar.tuning;

function take(s: ShapeState) {
  sh.cards = s.items.map((i) => {
    const shape = chordShape(i.id);
    if (!shape) throw new Error(`${i.id}: not in the app`);
    const lowest = Number(i.frets.split(' ').find((f) => f !== 'x'));
    return { ...i, voicing: voicing(shape, 'C', lowest - shape.notes[0].at, tuning) };
  });
  verdicts.clear();
  for (const [id, a] of Object.entries(s.decisions)) verdicts.set(id, a);
  if (!sh.cards.some((c) => c.id === sh.id)) sh.id = (sh.cards.find((c) => !verdicts.has(c.id)) ?? sh.cards[0])?.id ?? '';
}

export const loadShapes = async () => {
  await unsaved.save();
  take(await call<ShapeState>('GET', 'shapes'));
};

export const fits = (c: Card, filter: ShapeFilter) => filter === 'all' || (filter === 'todo' ? !verdicts.has(c.id) : verdicts.get(c.id) === filter);

/** Decide a shape, or take the decision back when it is the same one again. */
export function judge(id: string, action: ShapeAction) {
  const now = verdicts.get(id) === action ? null : action;
  if (now) verdicts.set(id, now);
  else verdicts.delete(id);
  unsaved.set(id, now);
}

export function toNextUndecided() {
  const at = sh.cards.findIndex((c) => c.id === sh.id);
  const next = [...sh.cards.slice(at + 1), ...sh.cards.slice(0, at)].find((c) => !verdicts.has(c.id));
  if (next) sh.id = next.id;
}

export async function applyShapes() {
  st.busy = true;
  st.error = '';
  try {
    await unsaved.save();
    const r = await call<ShapeApplyResult>('POST', 'shapes/apply');
    take(r);
    sh.applied = r.applied;
    // The previews may show a shape that is gone.
    st.version++;
  } catch (e) {
    st.error = (e as Error).message;
  } finally {
    st.busy = false;
  }
}
