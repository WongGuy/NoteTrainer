<script lang="ts">
  // A chart as written: bars in rows, a new row for each section. The page picks bars
  // on it to practice, a session lights the chord to play and then leaves each
  // chord's time and misses under it, and the editor picks the chord to change.
  import { ai } from '../../../shared/ai';
  import { chordText, type Bar, type BarRange, type Jump } from '../../../shared/chart';
  import { asShown } from '../../../shared/theory';
  import { blurAfterMouse } from '../lib/focus';
  import { markKey, type ChordMark } from '../lib/charts.svelte';

  let {
    bars,
    current,
    range = null,
    marks,
    onRange,
    selected,
    onSelect,
  }: {
    bars: readonly Bar[];
    /** The chord to play now, while a session runs. */
    current?: { bar: number; index: number };
    /** The bars being practiced; null for all. */
    range?: BarRange | null;
    /** How each chord went, by markKey. */
    marks?: Record<string, ChordMark>;
    /** Bars can be picked: a click for one, a drag (or Shift) for more, or by the handles around `range`. */
    onRange?: (range: BarRange | null) => void;
    /** Editing: the chord being changed; one past the bar's last is a new one. */
    selected?: { bar: number; chord: number };
    /** A click on a bar, or on one of its chords. */
    onSelect?: (bar: number, chord?: number) => void;
  } = $props();

  function jumpText({ from, to }: Jump): string {
    const go = from === 'start' ? 'D.C.' : 'D.S.';
    if (!to) return go;
    return `${go} al ${to === 'fine' ? 'Fine' : to === 'coda' ? 'Coda' : `${to.ending}.`}`;
  }

  let segno = $derived(bars.some((b) => b.jump?.from === 'segno'));
  /** Coda signs mean something only when there is a jump to one. */
  let coda = $derived(bars.some((b) => b.jump?.to === 'coda'));
  const barText = (b: Bar) => (b.noChord ? 'N.C.' : asShown(b.chords.map(chordText).join(' ')));

  // Keep the bar being played, or changed, on screen.
  const items: HTMLElement[] = [];
  let shown = $derived(current?.bar ?? selected?.bar);
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  $effect(() => {
    if (shown != null) items[shown]?.scrollIntoView({ block: 'nearest', behavior: reduceMotion.matches ? 'auto' : 'smooth' });
  });

  // ---- Picking bars ---------------------------------------------------------
  /** The bar a drag started on. */
  let anchor: number | null = null;
  /** The drag began on the only bar picked, so letting go there drops it. */
  let again = false;
  const barAt = (el: Element | null) => {
    const i = el?.closest<HTMLElement>('[data-bar]')?.dataset.bar;
    return i === undefined ? null : Number(i);
  };
  const span = (a: number, b: number): BarRange => [Math.min(a, b), Math.max(a, b)];

  function press(e: PointerEvent) {
    const i = barAt(e.target as Element);
    if (!onRange || i == null || e.button !== 0) return;
    if (e.shiftKey && range) return onRange(span(i < range[0] ? range[1] : range[0], i));
    anchor = i;
    again = range?.[0] === i && range[1] === i;
    onRange([i, i]);
  }
  function drag(e: PointerEvent) {
    if (anchor == null || !onRange) return;
    const i = barAt(document.elementFromPoint(e.clientX, e.clientY));
    if (i == null) return;
    const to = span(anchor, i);
    if (range?.[0] === to[0] && range[1] === to[1]) return;
    again = false;
    onRange(to);
  }
  function release() {
    if (anchor != null && again) onRange?.(null);
    anchor = null;
  }
  function click(e: MouseEvent & { currentTarget: HTMLElement }, i: number) {
    blurAfterMouse(e);
    if (onSelect) {
      const c = (e.target as Element).closest<HTMLElement>('[data-chord]')?.dataset.chord;
      onSelect(i, c === undefined ? undefined : Number(c));
    } else if (e.detail === 0) {
      // From the keyboard; the pointer picked it already.
      if (e.shiftKey && range) onRange?.(span(i < range[0] ? range[1] : range[0], i));
      else onRange?.(range?.[0] === i && range[1] === i ? null : [i, i]);
    }
  }

  // ---- Handles -------------------------------------------------------------
  /** Which end of the range: its first bar or its last. */
  type End = 0 | 1;
  const ENDS: { end: End; label: string }[] = [
    { end: 0, label: ai('First bar') },
    { end: 1, label: ai('Last bar') },
  ];
  let width = $state(0);
  let grabbed = $state<End | null>(null);
  /** Where the handles stand on the sheet. */
  let places = $state<{ x: number; y: number; height: number }[]>([]);
  $effect(() => {
    void width; // rows change with it
    if (!range || !onRange || !items[range[1]]) return void (places = []);
    places = ENDS.map(({ end }) => {
      const el = items[range[end]].querySelector<HTMLElement>('.chords')!;
      return { x: el.offsetLeft + (end ? el.offsetWidth : 0), y: el.offsetTop, height: el.offsetHeight };
    });
  });

  /** The bar whose edge is nearest the pointer, in the row nearest it. */
  function barNear(e: PointerEvent, end: End): number {
    let best = { bar: 0, dx: Infinity, dy: Infinity };
    for (let bar = 0; bar < bars.length; bar++) {
      const r = items[bar].getBoundingClientRect();
      const dx = Math.abs(e.clientX - (end ? r.right : r.left));
      const dy = Math.max(r.top - e.clientY, e.clientY - r.bottom, 0);
      if (dy < best.dy || (dy === best.dy && dx < best.dx)) best = { bar, dx, dy };
    }
    return best.bar;
  }
  /** Move one end, no further than the other. */
  function moveEnd(end: End, bar: number) {
    if (!range || !onRange) return;
    const to: BarRange = end ? [range[0], Math.min(Math.max(bar, range[0]), bars.length - 1)] : [Math.max(Math.min(bar, range[1]), 0), range[1]];
    if (to[end] !== range[end]) onRange(to);
  }
  function grab(e: PointerEvent & { currentTarget: HTMLElement }, end: End) {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    grabbed = end;
  }
  function onHandleKey(e: KeyboardEvent, end: End) {
    const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
    if (!by || !range) return;
    e.preventDefault();
    moveEnd(end, range[end] + by);
    items[range[end]]?.scrollIntoView({ block: 'nearest' });
  }

  /** How all of a bar's chords went, for one shown as a repeat sign. */
  function barMark(i: number, b: Bar): ChordMark | undefined {
    const all = b.chords.flatMap((_, index) => marks?.[markKey({ bar: i, index })] ?? []);
    const times = all.flatMap((m) => m.ms ?? []);
    if (!all.length) return undefined;
    return { ms: times.length ? times.reduce((a, c) => a + c) / times.length : null, misses: all.reduce((n, m) => n + m.misses, 0) };
  }
</script>

<svelte:window onpointermove={drag} onpointerup={release} />

{#snippet mark(m: ChordMark | undefined)}
  {#if m}
    <span class="mark num">{#if m.ms != null}{(m.ms / 1000).toFixed(1)}s{/if}{#if m.misses}<b>{m.misses}✗</b>{/if}</span>
  {/if}
{/snippet}

{#snippet content(b: Bar, i: number)}
  {@const at = selected?.bar === i ? selected.chord : -1}
  {#if b.noChord}<span class="chord same">N.C.</span>
  {:else if b.same}
    <span class="chord same" class:lit={current?.bar === i}>{b.same === 1 ? '%' : '%%'}{@render mark(barMark(i, b))}</span>
  {:else}
    {#each b.chords as c, n}
      <span class="chord" class:lit={current?.bar === i && current.index === n} class:at={at === n} data-chord={n}
        ><span class="name">{asShown(c.root)}<span class="q">{asShown(c.quality)}</span>{#if c.bass}<span class="q">/{asShown(c.bass)}</span>{/if}</span
        >{@render mark(marks?.[markKey({ bar: i, index: n })])}</span
      >
    {/each}
    {#if at === b.chords.length}<span class="chord at"><span class="name new"></span></span>{/if}
  {/if}
{/snippet}

<div class="sheet" bind:clientWidth={width}>
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions (each bar is a button; this only follows a drag over them) -->
  <ol aria-label={ai('Bars')} onpointerdown={press}>
    {#each bars as b, i}
      <li
        bind:this={items[i]}
        class:row={b.section}
        class:now={current?.bar === i || selected?.bar === i}
        class:in={onRange && range && i >= range[0] && i <= range[1]}
        class:out={range && (i < range[0] || i > range[1])}
        class:double={b.double || i === bars.length - 1 || bars[i + 1].section}
        class:open={b.repeatStart}
        class:close={b.repeatEnd}
      >
        <span class="marks">
          {#if b.section}<b>{b.section}</b>{/if}
          {#if b.ending}<span class="ending">{b.ending}.</span>{/if}
          {#if b.time && (i > 0 || b.time !== '4/4')}<span>{b.time}</span>{/if}
          {#if segno && b.segno}<span class="sign">𝄋</span>{/if}
          {#if coda && b.coda === 'before'}<span class="sign">𝄌</span>{/if}
          <span class="end">
            {#if coda && b.coda === 'after'}<span class="sign">𝄌</span>{/if}
            {#if b.fine}Fine{/if}
            {#if b.jump}{jumpText(b.jump)}{/if}
            {#if b.repeatEnd && b.repeatEnd > 2}{b.repeatEnd}×{/if}
          </span>
        </span>
        {#if onRange || onSelect}
          <button
            class="chords"
            class:many={b.chords.length > 2 && !b.same}
            data-bar={i}
            aria-label={ai(`Bar ${i + 1}: ${barText(b)}`)}
            aria-current={(onSelect ? selected?.bar === i : range && i >= range[0] && i <= range[1]) || undefined}
            onclick={(e) => click(e, i)}>{@render content(b, i)}</button
          >
        {:else}
          <span class="chords" class:many={b.chords.length > 2 && !b.same}>{@render content(b, i)}</span>
        {/if}
      </li>
    {/each}
  </ol>
  {#if range}
    {#each places as p, i}
      {@const { end, label } = ENDS[i]}
      <div
        class="handle"
        class:grabbed={grabbed === end}
        style:left="{p.x}px"
        style:top="{p.y}px"
        style:height="{p.height}px"
        role="slider"
        tabindex="0"
        aria-label={label}
        aria-valuemin={end ? range[0] + 1 : 1}
        aria-valuemax={end ? bars.length : range[1] + 1}
        aria-valuenow={range[end] + 1}
        onpointerdown={(e) => grab(e, end)}
        onpointermove={(e) => grabbed === end && moveEnd(end, barNear(e, end))}
        onlostpointercapture={() => (grabbed = null)}
        onkeydown={(e) => onHandleKey(e, end)}
      ></div>
    {/each}
  {/if}
</div>

<style>
  .sheet {
    position: relative;
    container-type: inline-size;
  }
  ol {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    row-gap: 0.5rem;
    user-select: none;
  }
  /* Two long chords in a bar need the room. */
  @container (max-width: 42rem) {
    ol {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  @container (min-width: 68rem) {
    ol {
      grid-template-columns: repeat(8, minmax(0, 1fr));
    }
  }
  li {
    transition: opacity 0.125s;
    /* Clear of what the page keeps on screen above and below the chart; a row more, to read ahead. */
    scroll-margin-block: calc(var(--above, 0px) + 0.5rem) calc(var(--below, 0px) + 6rem);
  }
  .row {
    grid-column-start: 1;
  }
  .out {
    opacity: 0.35;
  }
  .marks {
    display: flex;
    gap: 0.5em;
    height: 1.5em;
    font-size: 0.8rem;
    color: var(--ink-2);
    white-space: nowrap;
  }
  .marks .end {
    margin-left: auto;
    padding-right: 0.4em;
  }
  .sign {
    font-size: 1.4rem;
    line-height: 0.8;
  }
  .ending {
    flex: 1;
    border: solid var(--ink-3);
    border-width: 1px 0 0 1px;
    padding-left: 0.3em;
  }
  .chords {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 0.2rem;
    width: 100%;
    height: 3.2rem;
    padding: 0 0.5rem;
    border: 0 solid var(--ink-3);
    border-left-width: 2px;
    border-radius: 0;
    background: transparent;
    color: var(--ink);
    font-size: 1.35rem;
    line-height: 1.2;
    text-align: left;
    white-space: nowrap;
  }
  button.chords:hover {
    background: var(--surface-2);
    color: var(--ink);
  }
  .many {
    font-size: 1rem;
  }
  .chord {
    flex: 1 0 auto;
    display: flex;
    flex-direction: column;
    transition: color 0.125s;
  }
  .q {
    font-size: 0.7em;
  }
  .same {
    color: var(--ink-2);
  }
  .mark {
    font-size: 0.75rem;
    font-weight: 400;
    line-height: 1.3;
    color: var(--ink-3);
  }
  .mark b {
    margin-left: 0.4em;
    color: var(--bad-ink);
  }
  /* The bars picked; in a session, only the one being played. */
  .in .chords,
  .in button.chords:hover,
  .now .chords,
  .now button.chords:hover {
    background: var(--accent-soft);
  }
  .lit {
    color: var(--main-color);
    font-weight: 700;
  }
  /* The chord being changed. */
  .at .name {
    align-self: flex-start;
    box-shadow: 0 3px 0 var(--caret-color);
    color: var(--main-color);
  }
  .new {
    width: 1em;
    height: 1.2em;
  }
  .double .chords {
    border-right-width: 2px;
  }
  /* A repeat's two dots, inside a thicker line. */
  .open .chords {
    border-left-width: 4px;
  }
  .close .chords {
    border-right-width: 4px;
  }
  .open .chords::before,
  .close .chords::after {
    content: ':';
    color: var(--ink-2);
    font-weight: 700;
  }
  .open .chords::before {
    margin: 0 0.1rem 0 -0.4rem;
  }
  .close .chords::after {
    margin: 0 -0.4rem 0 auto;
  }
  /* Wider than what is drawn, to be easy to grab. */
  .handle {
    --w: 1.75rem;
    position: absolute;
    width: var(--w);
    margin-left: calc(var(--w) / -2);
    cursor: grab;
    touch-action: none;
  }
  .handle.grabbed {
    cursor: grabbing;
  }
  .handle::before {
    content: '';
    position: absolute;
    inset: -4px calc(50% - 2px);
    border-radius: 2px;
    background: var(--accent);
  }
  .handle:hover::before,
  .handle.grabbed::before {
    background: var(--ink);
  }
</style>
