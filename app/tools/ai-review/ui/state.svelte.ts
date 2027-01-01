// What the review page knows: the view, the texts, the decisions, and where each text shows.

import { SvelteMap } from 'svelte/reactivity';
import { ai } from '../../../shared/ai';
import { errorScene, SCENES } from '../preview/scenes';
import type { Change, Review } from '../preview/runtime';
import { partsOf, type Action, type ApplyResult, type Decision, type Item, type State } from '../types';

export type Filter = 'concern' | 'todo' | 'all' | Action;

export type View = 'texts' | 'shapes';

const PLACES = 'ai-review.places';
const SAME = 'ai-review.same';

/** In the address in place of a text's id. */
const SHAPES_HASH = '#shapes';

export const st = $state({
  view: (location.hash === SHAPES_HASH ? 'shapes' : 'texts') as View,
  items: [] as Item[],
  problems: [] as string[],
  /** The text being looked at. */
  id: location.hash === SHAPES_HASH ? '' : location.hash.slice(1),
  filter: 'todo' as Filter,
  search: '',
  /** A decision also goes to the other texts that read the same. */
  same: localStorage.getItem(SAME) === '1',
  /** Scenes still to look through for texts. */
  scanning: 0,
  busy: false,
  /** How many texts the last Apply changed. */
  applied: null as number | null,
  error: '',
  /** Goes up when the source changed, so the preview loads again. */
  version: 0,
});
export const decisions = new SvelteMap<string, Decision>();
/** The scenes each text shows in. */
export const places = new SvelteMap<string, string[]>(
  Object.entries(JSON.parse(localStorage.getItem(PLACES) ?? '{}') as Record<string, string[]>),
);

export async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/__review/${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error);
  return data;
}

function take(s: State) {
  st.items = s.items;
  st.problems = s.problems;
  decisions.clear();
  for (const [id, d] of Object.entries(s.decisions)) decisions.set(id, d);
  if (st.filter === 'concern' && !s.items.some((i) => i.concern)) st.filter = 'todo';
  if (!s.items.some((i) => i.id === st.id)) st.id = (visible()[0] ?? s.items[0])?.id ?? '';
}

export const load = async () => {
  const s = await call<State>('GET', 'state');
  if (s.items.some((i) => i.concern)) st.filter = 'concern';
  take(s);
};

/** Keeps decisions on disk; several changes at once go together. */
export function saver<T>(path: string) {
  let unsaved: Record<string, T | null> = {};
  let timer = 0;
  async function save() {
    clearTimeout(timer);
    const changes = unsaved;
    unsaved = {};
    if (!Object.keys(changes).length) return;
    try {
      await call('PUT', path, changes);
      st.error = '';
    } catch {
      unsaved = { ...changes, ...unsaved };
      st.error = ai('Not saved. Review server stopped?');
    }
  }
  addEventListener('pagehide', () => void save());
  return {
    save,
    /** Null: undecided again. */
    set(id: string, decision: T | null, wait = 0) {
      unsaved[id] = decision;
      clearTimeout(timer);
      timer = window.setTimeout(() => void save(), wait);
    },
  };
}
const unsaved = saver<Decision>('decisions');

export const current = () => st.items.find((i) => i.id === st.id);
export const twinsOf = (item: Item) => st.items.filter((i) => i !== item && i.text === item.text);

export function matches(item: Item, filter: Filter): boolean {
  const d = decisions.get(item.id)?.action;
  if (filter === 'concern') return !!item.concern;
  return filter === 'all' || (filter === 'todo' ? !d : d === filter);
}
export function visible(): Item[] {
  const q = st.search.trim().toLowerCase();
  return st.items.filter((i) => matches(i, st.filter) && (!q || i.text.toLowerCase().includes(q) || i.file.toLowerCase().includes(q)));
}

export function select(id: string) {
  st.id = id;
  history.replaceState(null, '', `#${id}`);
}
export function show(view: View) {
  st.view = view;
  history.replaceState(null, '', view === 'shapes' ? SHAPES_HASH : `#${st.id}`);
}
/** The address was changed by hand. */
export function fromHash() {
  if (location.hash === SHAPES_HASH) return show('shapes');
  st.view = 'texts';
  if (location.hash) select(location.hash.slice(1));
}

/** The text `by` steps from this one in the list. A decided text may have left the list, so go by the order in the source. */
function neighbor(by: 1 | -1, ok: (i: Item) => boolean = () => true): Item | undefined {
  const list = visible().filter((i) => i.id !== st.id && ok(i));
  const at = st.items.findIndex((i) => i.id === st.id);
  const order = new Map(st.items.map((i, n) => [i.id, n]));
  return by > 0
    ? (list.find((i) => order.get(i.id)! > at) ?? list[0])
    : (list.findLast((i) => order.get(i.id)! < at) ?? list.at(-1));
}
export function move(by: 1 | -1) {
  const next = neighbor(by);
  if (next) select(next.id);
}
export function nextUndecided() {
  const next = neighbor(1, (i) => !decisions.has(i.id));
  if (next) select(next.id);
}

/** Decide a text (null: undecided again), and the ones that read the same if chosen. */
export function decide(item: Item, action: Action | null, text?: string) {
  for (const i of st.same ? [item, ...twinsOf(item)] : [item]) {
    const d = action && { action, twins: i.twins, ...(text === undefined ? {} : { text }) };
    // The same words can hold other values (or be too complex to rewrite).
    if (d && text !== undefined && !partsOf(text, i)) continue;
    if (d) decisions.set(i.id, d);
    else decisions.delete(i.id);
    unsaved.set(i.id, d, text === undefined ? 0 : 300);
  }
  st.applied = null;
}

export function setSame(on: boolean) {
  st.same = on;
  localStorage.setItem(SAME, on ? '1' : '');
}

export const count = (action: Action) => st.items.filter((i) => decisions.get(i.id)?.action === action).length;

export async function apply() {
  st.busy = true;
  st.error = '';
  try {
    await unsaved.save();
    const r = await call<ApplyResult>('POST', 'apply');
    take(r);
    st.applied = r.applied;
    st.version++;
    void scanPlaces();
  } catch (e) {
    st.error = (e as Error).message;
  } finally {
    st.busy = false;
  }
}

/** The removals as a request for Claude: what goes with each text is a judgment call. */
export function removals(): string {
  const list = st.items.filter((i) => decisions.get(i.id)?.action === 'remove');
  return [
    ai('Remove these texts from app/, plus anything that only existed to show them (elements, props, unused code). Leave everything else as it is.'),
    '',
    ...list.map((i) => `- ${i.file}:${i.line} ${i.attr ? `(${i.attr}) ` : ''}${JSON.stringify(i.text)}`),
  ].join('\n');
}

// ---- Previews ---------------------------------------------------------------

/** Decisions as the preview shows them. */
export function changes(): Map<string, Change> {
  return new Map(
    st.items.flatMap((i): [string, Change][] => {
      const d = decisions.get(i.id);
      if (d?.action === 'remove') return [[i.id, { removed: true }]];
      const parts = d?.action === 'rewrite' ? partsOf(d.text ?? '', i) : null;
      return parts ? [[i.id, { parts }]] : [];
    }),
  );
}

/** Load a scene in a frame. Resolves once it is set up. */
export async function openScene(frame: HTMLIFrameElement, scene: string, text = ''): Promise<Review> {
  // Until it is set up: a page that focuses a field as it opens would take the focus from here.
  frame.inert = true;
  const loaded = new Promise((r) => frame.addEventListener('load', r, { once: true }));
  // Not frame.src: that would add a step to the browser's Back button.
  frame.contentWindow!.location.replace(`/app?scene=${scene}${text && `&text=${text}`}`);
  await loaded;
  const { __review } = frame.contentWindow as unknown as { __review: Review };
  await __review.ready;
  frame.inert = frame.classList.contains('scan');
  return __review;
}

/** The scenes to show a text in, best first. Empty: it shows nowhere. */
export function scenesOf(item: Item): string[] {
  const found = places.get(item.id);
  if (found?.length) return found;
  const e = errorScene(item);
  return e ? [e] : [];
}

let scan = 0;
/** Go through every scene in hidden frames, to learn where each text shows. */
export async function scanPlaces() {
  const run = ++scan;
  // A page in the background isn't drawn, so its canvas texts would be missed.
  while (document.hidden) await new Promise((r) => document.addEventListener('visibilitychange', r, { once: true }));
  const found = new Map<string, Set<string>>();
  const queue = SCENES.map((s) => s.id);
  st.scanning = queue.length;
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      const frame = document.createElement('iframe');
      frame.className = 'scan';
      frame.tabIndex = -1;
      frame.ariaHidden = 'true';
      document.body.append(frame);
      for (let s = queue.shift(); s && run === scan; s = queue.shift()) {
        const r = await openScene(frame, s);
        if (run !== scan) break;
        for (const id of r.ids()) {
          if (!found.has(id)) found.set(id, new Set());
          found.get(id)!.add(s);
          if (!places.get(id)?.includes(s)) places.set(id, [...(places.get(id) ?? []), s]);
        }
        st.scanning--;
      }
      frame.remove();
    }),
  );
  if (run !== scan) return;
  // In the scenes' own order, and without what is no longer there.
  places.clear();
  for (const [id, set] of found) places.set(id, SCENES.map((s) => s.id).filter((s) => set.has(s)));
  localStorage.setItem(PLACES, JSON.stringify(Object.fromEntries(places)));
  st.scanning = 0;
}
