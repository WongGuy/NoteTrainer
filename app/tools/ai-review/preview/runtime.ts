// Runs in the previewed app before any of its code. Keeps track of where each
// ai() text is on the page, shows rewrites in its place, and points one out.

import type { Item, Part } from '../types';
import { isTagged, tag, untag } from '../marker';

/** How a decided text shows: its new wording, or struck through when it is to be removed. */
export interface Change {
  parts?: Part[];
  removed?: boolean;
}

interface Span {
  id: string;
  start: number;
  end: number;
}
/** A string on the page made of one or more ai() texts. */
interface Spot {
  raw: string;
  shown: string;
  spans: Span[];
}
/** One text at one place. */
interface Place {
  id: string;
  node: Node;
  /** The attribute it is in, or null for text on the page. */
  attr: string | null;
}
export interface Shown {
  /** Which of its places this is, and how many there are. */
  at: number;
  of: number;
  attr: string | null;
}

// Browsers can stop drawing a frame that is covered, as the ones looking for
// texts are. Anything waiting for the next drawing then goes ahead on a timer.
{
  const { requestAnimationFrame: draw, cancelAnimationFrame: cancel } = window;
  const waiting = new Map<number, () => void>();
  let last = 0;
  window.requestAnimationFrame = (fn) => {
    const id = ++last;
    const run = () => {
      waiting.get(id)?.();
      fn(performance.now());
    };
    const frame = draw(run);
    const timer = setTimeout(run, 100);
    waiting.set(id, () => {
      waiting.delete(id);
      cancel(frame);
      clearTimeout(timer);
    });
    return id;
  };
  window.cancelAnimationFrame = (id) => waiting.get(id)?.();
}

// ---- Texts as they are made -------------------------------------------------

/** For each id, the values that went into each text made from it. */
const made = new Map<string, Map<string, Record<string, string>>>();
/** The items reviewed, put in the page by the server. */
export const items = (window as unknown as { __reviewItems: Pick<Item, 'id' | 'parts'>[] }).__reviewItems;
/** The names of each item's values, in order. */
const names = new Map(items.map((i) => [i.id, (i.parts ?? []).flatMap((p) => ('name' in p ? [p.name] : []))]));
let changes = new Map<string, Change>();

function make(id: string) {
  return (text: string | TemplateStringsArray, ...values: unknown[]) => {
    const strings = typeof text === 'string' ? [text] : text;
    const out = strings.map((s, i) => s + (i < values.length ? String(values[i]) : '')).join('');
    const seen = made.get(id) ?? new Map<string, Record<string, string>>();
    made.set(id, seen);
    if (seen.size > 200) seen.delete(seen.keys().next().value!);
    seen.set(
      untag(out).text,
      Object.fromEntries(values.map((v, i) => [names.get(id)?.[i] ?? String(i), untag(String(v)).text])),
    );
    return out + tag(id);
  };
}
(globalThis as unknown as { __ai: typeof make }).__ai = make;

/** Take the tags out of a string, find each text in it, and put rewrites in. */
function read(raw: string): Spot {
  const { text, ends } = untag(raw);
  let shown = text;
  const spans: Span[] = [];
  let shift = 0;
  for (const { id, end } of ends) {
    // The text the tag closes: the longest one made that ends right there.
    const before = text.slice(0, end).toLowerCase();
    const match = [...(made.get(id) ?? [])].filter(([t]) => before.endsWith(t.toLowerCase())).sort((a, b) => b[0].length - a[0].length)[0];
    const length = match?.[0].length ?? end;
    const span = { id, start: end - length + shift, end: end + shift };
    // A text inside this one that was rewritten has already moved its start.
    for (const s of spans) if (s.start >= end - length && s.end <= span.end) span.start = Math.min(span.start, s.start);
    const parts = changes.get(id)?.parts;
    if (parts && match) {
      const next = parts.map((p) => ('text' in p ? p.text : (match[1][p.name] ?? ''))).join('');
      shown = shown.slice(0, span.start) + next + shown.slice(span.end);
      shift += next.length - (span.end - span.start);
      span.end = span.start + next.length;
    }
    spans.push(span);
  }
  return { raw, shown, spans };
}

// ---- Texts on the page --------------------------------------------------------

const texts = new Map<Text, Spot>();
const attrs = new Map<Element, Map<string, Spot>>();

function readText(node: Text) {
  const value = node.nodeValue ?? '';
  if (isTagged(value)) {
    const spot = read(value);
    texts.set(node, spot);
    node.nodeValue = spot.shown;
  } else if (texts.get(node)?.shown !== value) texts.delete(node);
}

function readAttr(el: Element, name: string) {
  const value = el.getAttribute(name);
  if (value != null && isTagged(value)) {
    const spot = read(value);
    if (!attrs.has(el)) attrs.set(el, new Map());
    attrs.get(el)!.set(name, spot);
    el.setAttribute(name, spot.shown);
  } else if (attrs.get(el)?.get(name)?.shown !== value) attrs.get(el)?.delete(name);
}

function readTree(root: Node) {
  if (root instanceof Text) return readText(root);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let n: Node | null = root; n; n = walker.nextNode()) {
    if (n instanceof Text) readText(n);
    else if (n instanceof Element) for (const a of [...n.attributes]) if (isTagged(a.value)) readAttr(n, a.name);
  }
}

// Runs before the page is painted, so the tags are never drawn.
new MutationObserver((list) => {
  for (const m of list) {
    if (m.type === 'characterData') readText(m.target as Text);
    else if (m.type === 'attributes') readAttr(m.target as Element, m.attributeName!);
    else m.addedNodes.forEach(readTree);
  }
}).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });

// Text drawn on a canvas: taken from the drawing calls.
interface Drawn {
  at: number;
  box: DOMRect;
}
const drawn = new Map<HTMLCanvasElement, Map<string, Drawn>>();
{
  const proto = CanvasRenderingContext2D.prototype;
  const { fillText, measureText } = proto;
  proto.measureText = function (text) {
    return measureText.call(this, isTagged(text) ? read(text).shown : text);
  };
  proto.fillText = function (text, x, y, ...rest) {
    if (!isTagged(text)) return fillText.call(this, text, x, y, ...rest);
    const { shown, spans } = read(text);
    fillText.call(this, shown, x, y, ...rest);
    const m = measureText.call(this, shown);
    const t = this.getTransform();
    const corners = [
      [x - m.actualBoundingBoxLeft, y - m.actualBoundingBoxAscent],
      [x + m.actualBoundingBoxRight, y + m.actualBoundingBoxDescent],
      [x + m.actualBoundingBoxRight, y - m.actualBoundingBoxAscent],
      [x - m.actualBoundingBoxLeft, y + m.actualBoundingBoxDescent],
    ].map(([cx, cy]) => t.transformPoint(new DOMPoint(cx, cy)));
    const xs = corners.map((c) => c.x);
    const ys = corners.map((c) => c.y);
    const box = new DOMRect(Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    if (!drawn.has(this.canvas)) drawn.set(this.canvas, new Map());
    for (const s of spans) drawn.get(this.canvas)!.set(s.id, { at: performance.now(), box });
  };
}

/** Every place on the page now, in page order: what can be seen, then tooltips and screen-reader text. */
function places(id?: string): Place[] {
  const out: Place[] = [];
  for (const [node, spot] of texts) {
    if (!node.isConnected) texts.delete(node);
    else for (const s of spot.spans) if (!id || s.id === id) out.push({ id: s.id, node, attr: null });
  }
  for (const [canvas, list] of drawn) {
    if (!canvas.isConnected) drawn.delete(canvas);
    else for (const [i, d] of list) if ((!id || i === id) && performance.now() - d.at < 1000) out.push({ id: i, node: canvas, attr: null });
  }
  for (const [el, list] of attrs) {
    if (!el.isConnected) attrs.delete(el);
    else for (const [attr, spot] of list) for (const s of spot.spans) if (!id || s.id === id) out.push({ id: s.id, node: el, attr });
  }
  const order = (a: Place, b: Place) => (a.node.compareDocumentPosition(b.node) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
  const seen = (p: Place) => p.attr === null || p.attr === 'placeholder';
  return out.sort((a, b) => Number(seen(b)) - Number(seen(a)) || (a.node === b.node ? 0 : order(a, b)));
}

// ---- Pointing one out -----------------------------------------------------------

const layer = document.createElement('div');
layer.popover = 'manual';
layer.style.cssText = 'position:fixed;inset:0;width:auto;height:auto;margin:0;padding:0;border:0;background:none;overflow:visible;pointer-events:none';
const frame = document.createElement('div');
const chip = document.createElement('div');
frame.style.cssText = 'position:absolute;border:3px solid #ff2d95;border-radius:6px;box-shadow:0 0 0 9999px rgb(0 0 0/.28)';
chip.style.cssText = 'position:absolute;max-width:min(34rem,90vw);padding:.4rem .6rem;border-radius:6px;background:#ff2d95;color:#fff;font:14px/1.35 system-ui,sans-serif';
layer.append(frame, chip);

const strikes = new Highlight();
CSS.highlights.set('ai-removed', strikes);
const style = document.createElement('style');
style.textContent =
  '::highlight(ai-removed){text-decoration:line-through;color:#ff5c5c} *,::before,::after{animation:none!important}';

let current: Place | null = null;
let opened: { el: HTMLElement; css: string }[] = [];

/** Show what is only there on hover (a menu), so the text in it can be seen. */
function reveal(el: Element | null) {
  for (const { el: o, css } of opened) o.style.cssText = css;
  opened = [];
  for (let e = el; e instanceof HTMLElement || e instanceof SVGElement; e = e.parentElement) {
    const s = getComputedStyle(e);
    if (!(e instanceof HTMLElement) || (s.opacity !== '0' && s.visibility !== 'hidden')) continue;
    opened.push({ el: e, css: e.style.cssText });
    e.style.transition = 'none';
    if (s.opacity === '0') e.style.opacity = '1';
    if (s.visibility === 'hidden') e.style.visibility = 'visible';
  }
}

function spanRange(node: Text, id: string): Range | null {
  const s = texts.get(node)?.spans.find((x) => x.id === id);
  if (!s) return null;
  const r = document.createRange();
  const max = node.length;
  r.setStart(node, Math.min(s.start, max));
  r.setEnd(node, Math.min(s.end, max));
  return r;
}

/** The box around a place, and the text to spell out when the page doesn't show it. */
function outline(p: Place): { box: DOMRect; label: string } {
  if (p.node instanceof HTMLCanvasElement && !p.attr) {
    const d = drawn.get(p.node)?.get(p.id)?.box ?? new DOMRect();
    const r = p.node.getBoundingClientRect();
    const [sx, sy] = [r.width / p.node.width, r.height / p.node.height];
    return { box: new DOMRect(r.x + d.x * sx, r.y + d.y * sy, d.width * sx, d.height * sy), label: '' };
  }
  let label = p.attr && p.attr !== 'placeholder' ? (attrs.get(p.node as Element)?.get(p.attr)?.shown ?? '') : '';
  if (p.node instanceof Text) {
    const box = spanRange(p.node, p.id)?.getBoundingClientRect();
    if (box?.width && box.height) return { box, label };
    label = p.node.nodeValue ?? '';
  }
  let el = p.node instanceof Element ? p.node : p.node.parentElement;
  while (el && !(el.getBoundingClientRect().width && el.getBoundingClientRect().height)) el = el.parentElement;
  return { box: el?.getBoundingClientRect() ?? new DOMRect(), label };
}

function draw() {
  if (current) {
    const { box, label } = outline(current);
    const pad = 4;
    Object.assign(frame.style, {
      left: `${box.x - pad}px`,
      top: `${box.y - pad}px`,
      width: `${box.width + 2 * pad}px`,
      height: `${box.height + 2 * pad}px`,
    });
    chip.hidden = !label;
    if (label) {
      if (chip.textContent !== label) chip.textContent = label;
      const below = box.bottom + 12 + chip.offsetHeight < innerHeight;
      chip.style.top = `${below ? box.bottom + 12 : Math.max(8, box.y - 12 - chip.offsetHeight)}px`;
      chip.style.left = `${Math.max(8, Math.min(box.x, innerWidth - chip.offsetWidth - 8))}px`;
    }
  }
  strikes.clear();
  for (const [node, spot] of texts) {
    if (!node.isConnected) continue;
    for (const s of spot.spans) if (changes.get(s.id)?.removed) strikes.add(spanRange(node, s.id)!);
  }
  requestAnimationFrame(draw);
}

function show(id: string, nth = 0): Shown | null {
  const all = places(id);
  if (!all.length) {
    current = null;
    if (layer.isConnected && layer.matches(':popover-open')) layer.hidePopover();
    return null;
  }
  const at = ((nth % all.length) + all.length) % all.length;
  current = all[at];
  const el = current.node instanceof Element ? current.node : current.node.parentElement;
  reveal(el);
  // The nearest thing with a size: an option in a closed list has none.
  let target = el;
  while (target && !target.getClientRects().length) target = target.parentElement;
  target?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  if (!layer.isConnected) document.body.append(layer, style);
  // Shown again each time, to sit above a dialog opened since.
  if (layer.matches(':popover-open')) layer.hidePopover();
  layer.showPopover();
  return { at, of: all.length, attr: current.attr };
}

function setChanges(next: Map<string, Change>) {
  changes = next;
  for (const [node, spot] of texts) {
    const s = read(spot.raw);
    texts.set(node, s);
    if (node.nodeValue !== s.shown) node.nodeValue = s.shown;
  }
  for (const [el, list] of attrs)
    for (const [name, spot] of list) {
      const s = read(spot.raw);
      list.set(name, s);
      if (el.getAttribute(name) !== s.shown) el.setAttribute(name, s.shown);
    }
}

let onPick: (id: string) => void = () => {};
// Clicking a text on the page picks it, instead of pressing what it is on.
for (const type of ['pointerdown', 'mousedown', 'click'])
  addEventListener(
    type,
    (e) => {
      if (!e.isTrusted) return;
      const at = e as MouseEvent;
      const hit = places().find((p) => {
        if (p.attr) return false;
        const { box } = outline(p);
        return at.clientX >= box.left && at.clientX <= box.right && at.clientY >= box.top && at.clientY <= box.bottom;
      });
      if (!hit) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (type === 'click') onPick(hit.id);
    },
    true,
  );

let onKey: (e: KeyboardEvent) => void = () => {};
// Keys are for the review page, even after a click in here.
for (const type of ['keydown', 'keyup', 'keypress'])
  addEventListener(
    type,
    (e) => {
      if (!e.isTrusted) return;
      e.stopImmediatePropagation();
      if (type === 'keydown') onKey(e as KeyboardEvent);
    },
    true,
  );

let done: () => void;
const ready = new Promise<void>((r) => (done = r));

export const review = {
  /** Resolves once the scene is set up. */
  ready,
  done: () => done(),
  setChanges,
  show,
  /** The ids on the page now. */
  ids: () => [...new Set(places().map((p) => p.id))],
  onPick: (fn: (id: string) => void) => (onPick = fn),
  onKey: (fn: (e: KeyboardEvent) => void) => (onKey = fn),
  /** A text made up for an item, tagged like the app's own. */
  sample: (id: string, parts: Part[], values: Record<string, string>) => {
    const text: string[] = [''];
    const v: string[] = [];
    for (const p of parts) {
      if ('text' in p) text[text.length - 1] += p.text;
      else {
        v.push(values[p.name] ?? p.name);
        text.push('');
      }
    }
    return make(id)(text as unknown as TemplateStringsArray, ...v);
  },
};
export type Review = typeof review;
(window as unknown as { __review: Review }).__review = review;
requestAnimationFrame(draw);
