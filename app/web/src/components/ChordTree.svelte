<script lang="ts">
  // The chords to learn, as a tree: a column a lesson, each chord with a line from the
  // one it grows from. Picking one shows its shapes, each with a switch to learn it.
  // Nothing is locked; the chords to go on with are only marked. On a narrow screen the
  // chords before and after the picked one take the map's place.
  import { ai } from '../../../shared/ai';
  import { LESSONS, TREE, chordChange, type TreeChord, type TreeShape } from '../../../shared/chordTree';
  import { INSTRUMENTS, stringNames } from '../../../shared/instruments';
  import { chords, deckNow, isLearned, learn } from '../lib/chords.svelte';
  import { CELL_H, CELL_W, MAP_H, MAP_W, chordY, lessonX, linePath, linePoints } from '../lib/chordMap';
  import { PAGE_LABEL } from '../lib/labels';
  import ShapeCard from './ShapeCard.svelte';

  /** Shapes known of a chord before the ones after it are marked as next. */
  const ENOUGH = 3;
  const names = stringNames(INSTRUMENTS.guitar.tuning);
  const LINES = TREE.filter((c) => c.parent).map((chord) => ({ chord, d: linePath(linePoints(chord)) }));

  let deck = $derived(deckNow());
  const on = (s: TreeShape) => chords.loaded && isLearned(s.shape.id);
  const known = (s: TreeShape) => deck.progress(s.shape.id) === 'known';
  const count = (c: TreeChord, is: (s: TreeShape) => boolean) => c.shapes.filter(is).length;
  /** Being learned, worth learning next, or neither. */
  const stateOf = (c: TreeChord) =>
    count(c, on) ? 'on' : c.parent && count(c.parent, known) >= Math.min(ENOUGH, c.parent.shapes.length) ? 'next' : 'far';
  let states = $derived(new Map(TREE.map((c) => [c, stateOf(c)])));
  const inState = (state: string) => TREE.filter((c) => states.get(c) === state);

  /** Until one is picked, the first that isn't all known. */
  let picked = $state.raw<TreeChord | null>(null);
  let chord = $derived(picked ?? TREE.find((c) => c.shapes.some((s) => on(s) && !known(s))) ?? TREE[0]);
  let bass = $state(0);
  const bassOf = (s: TreeShape) => s.notes[0].string;
  let strings = $derived([...new Set(chord.shapes.map(bassOf))].sort((a, b) => b - a));
  let shown = $derived(chord.shapes.filter((s) => !bass || bassOf(s) === bass));
  let off = $derived(shown.filter((s) => !on(s)));
  let opens = $derived(TREE.filter((c) => c.parent === chord));

  let cards = $state<HTMLElement>();
  function pick(c: TreeChord) {
    picked = c;
    bass = 0;
  }
  /** From the map, which can fill the window: bring the first shapes in under it. */
  function pickOnMap(c: TreeChord) {
    pick(c);
    const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    requestAnimationFrame(() => cards?.firstElementChild?.scrollIntoView({ block: 'nearest', behavior }));
  }

  const about = (c: TreeChord) => {
    const text = ai(`${c.label}, learning ${count(c, on)} of ${c.shapes.length}`);
    return states.get(c) === 'next' ? ai(`${text}, next`) : text;
  };
  const setShown = () => learn((off.length ? off : shown).map((s) => s.shape.id), off.length > 0);
</script>

{#snippet pips(c: TreeChord)}
  <span class="pips" aria-hidden="true">{#each c.shapes as s}<i class:on={on(s)} class:known={on(s) && known(s)}></i>{/each}</span>
{/snippet}

{#snippet chip(c: TreeChord, full = false)}
  <button class={['chord', states.get(c)]} class:full class:now={c === chord} aria-current={c === chord} aria-label={about(c)} onclick={() => pick(c)}>
    <span>{c.label}</span>
    {#if full}<span class="change">{chordChange(c)}</span>{@render pips(c)}{/if}
  </button>
{/snippet}

<section class="panel" aria-label={PAGE_LABEL.chords}>
  <div class="picker-head">
    <h2>{PAGE_LABEL.chords}</h2>
    <span class="key">
      <span><i class="known"></i>{ai('Known')}</span>
      <span><i></i>{ai('Learning')}</span>
      <span class="wide"><i class="next"></i>{ai('Next')}</span>
    </span>
  </div>

  <div class="scroll wide">
    <div class="map" style:width={`${MAP_W}px`} style:height={`${MAP_H}px`}>
      {#each LESSONS as name, i}<span class="lesson" style:left={`${lessonX(i)}px`} style:width={`${CELL_W}px`}>{name}</span>{/each}
      <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} aria-hidden="true">
        {#each ['far', 'next', 'on'] as state}
          {#each LINES as l}{#if states.get(l.chord) === state}<path d={l.d} class={state} />{/if}{/each}
        {/each}
      </svg>
      {#each TREE as c (c.id)}
        <button
          class={['chord', 'spot', states.get(c)]}
          class:now={c === chord}
          aria-current={c === chord}
          aria-label={about(c)}
          data-chord={c.id}
          style:left={`${lessonX(c.lesson)}px`}
          style:top={`${chordY(c.row)}px`}
          style:width={`${CELL_W}px`}
          style:height={`${CELL_H}px`}
          onclick={() => pickOnMap(c)}>{c.label}{@render pips(c)}</button
        >
      {/each}
    </div>
  </div>

  <div class="narrow strips">
    {#each [{ name: ai('Learning'), list: inState('on') }, { name: ai('Next'), list: inState('next') }] as strip}
      {#if strip.list.length}<div class="strip" role="group" aria-label={strip.name}><span>{strip.name}</span>{#each strip.list as c (c.id)}{@render chip(c)}{/each}</div>{/if}
    {/each}
  </div>

  {#if chord.parent}
    <div class="narrow side"><span>{ai('From')}</span>{@render chip(chord.parent, true)}</div>
  {/if}

  <div class="head">
    <strong>{chord.label}</strong>
    <span class="change">{chordChange(chord)}</span>
    {#if strings.length > 1}
      <span class="seg" role="group" aria-label={ai('Bass string')}>
        {#each [0, ...strings] as b}
          <button class:sel={bass === b} aria-pressed={bass === b} onclick={() => (bass = b)}>{b ? names[b - 1] : ai('All')}</button>
        {/each}
      </span>
    {/if}
    <button class="add" disabled={!chords.loaded} onclick={setShown}>{off.length ? ai(`Add ${off.length}`) : ai(`Remove ${shown.length}`)}</button>
  </div>
  <div class="cards" bind:this={cards}>
    {#each shown as s (`${chord.id} ${s.shape.id}`)}
      <ShapeCard
        shape={s}
        on={on(s)}
        known={on(s) && known(s)}
        far={!on(s) && s.parent != null && !s.near.some(known)}
        disabled={!chords.loaded}
        onLearn={(v) => learn([s.shape.id], v)}
      />
    {/each}
  </div>

  {#if opens.length}
    <div class="narrow side"><span>{ai('Opens')}</span>{#each opens as c (c.id)}{@render chip(c, true)}{/each}</div>
  {/if}
</section>

<style>
  section {
    --line: color-mix(in oklab, var(--faint-color) 45%, var(--bg-color));
  }
  .key {
    display: flex;
    gap: 1.25rem;
    font-size: 0.8rem;
    color: var(--sub-color);
  }
  .key > span {
    display: flex;
    align-items: center;
    gap: 0.45rem;
  }
  .key i {
    width: 14px;
    height: 14px;
    border: 1.5px solid var(--main-color);
    border-radius: 3px;
  }
  .key i.known {
    background: var(--main-color);
  }
  .key i.next {
    border-style: dashed;
  }
  .scroll {
    overflow-x: auto;
    padding-bottom: 0.5rem;
  }
  .map {
    position: relative;
    margin: 0 auto;
  }
  .map svg {
    position: absolute;
    inset: 0;
  }
  .lesson {
    position: absolute;
    top: 0;
    font-size: 0.8rem;
    color: var(--sub-color);
    text-align: center;
  }
  path {
    fill: none;
    stroke: var(--line);
    stroke-width: 1.5;
  }
  path.next {
    stroke: var(--main-color);
    stroke-dasharray: 4 4;
  }
  path.on {
    stroke: var(--main-color);
    stroke-width: 2;
  }
  .chord,
  .chord:hover {
    background: var(--sub-alt-color);
  }
  .chord {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    padding: 0 0.75rem;
    border: 1.5px solid var(--line);
    font-size: 0.82rem;
    line-height: 1.2;
    white-space: nowrap;
    color: var(--faint-color);
  }
  .chord.spot {
    position: absolute;
    padding: 0;
  }
  .chord.on {
    border-color: var(--main-color);
    color: var(--main-color);
  }
  .chord.next {
    border-color: var(--main-color);
    border-style: dashed;
    color: var(--text-color);
  }
  .chord:hover {
    border-color: var(--text-color);
    color: var(--text-color);
  }
  .chord.now {
    border-color: var(--text-color);
    border-style: solid;
    color: var(--text-color);
    background: color-mix(in oklab, var(--text-color) 14%, var(--bg-color));
  }
  .pips {
    display: flex;
    gap: 1px;
  }
  .pips i {
    width: 5px;
    height: 5px;
    border: 1px solid var(--line);
    border-radius: 1px;
    background: var(--line);
  }
  .pips i.on {
    border-color: var(--main-color);
    background: none;
  }
  .pips i.known {
    background: var(--main-color);
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 1.25rem;
    margin: 1.5rem 0 0.8rem;
  }
  .head strong {
    font-size: 1.9rem;
    font-weight: 400;
    line-height: 1.3;
    color: var(--main-color);
  }
  .head .change {
    margin-right: auto;
  }
  .change {
    color: var(--sub-color);
  }
  .add {
    min-width: 7.5rem;
    padding: 0.7em 1em;
    font-size: 0.9rem;
  }
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 15rem), 1fr));
    gap: 0.9rem;
  }
  .cards > :global(*) {
    scroll-margin: 1rem;
  }
  .narrow {
    display: none;
  }
  .strips {
    flex-direction: column;
    gap: 0.6rem;
  }
  .strip {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
    color: var(--sub-color);
    font-size: 0.9rem;
  }
  .strip .chord,
  .side .chord {
    min-height: 2.75rem;
  }
  .side {
    flex-direction: column;
    gap: 0.5rem;
    margin-top: 1.5rem;
    color: var(--sub-color);
  }
  .chord.full {
    display: grid;
    grid-template-columns: 1fr auto;
    justify-items: start;
    gap: 0.3rem 0.75rem;
    padding: 0.6rem 0.75rem;
    font-size: 0.95rem;
  }
  .chord.full .change {
    font-size: 0.8rem;
  }
  @media (max-width: 760px) {
    .wide,
    .key .wide {
      display: none;
    }
    .narrow {
      display: flex;
    }
  }
</style>
