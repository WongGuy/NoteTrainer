<script lang="ts">
  // The chords as a tree, to pick what to play from: a column a lesson, whose name picks
  // all of it, each chord with a line from the one it grows from. A picked chord's shapes show under it. Nothing is
  // locked; the chords the mix brings next are only marked. On a narrow screen the chords
  // are listed by lesson instead.
  import { ai } from '../../../shared/ai';
  import { LESSONS, TREE, chordChange, shapeGroups, type TreeChord } from '../../../shared/chordTree';
  import { asShown } from '../../../shared/theory';
  import { chords, deckNow, isSkipped, pickedChords, skip, togglePicks } from '../lib/chords.svelte';
  import { CELL_H, CELL_W, MAP_H, MAP_ORDER, MAP_W, chordY, lessonX, linePath, linePoints } from '../lib/chordMap';
  import { AUDIO_LABEL, PAGE_LABEL } from '../lib/labels';
  import { audio } from '../lib/audio/engine.svelte';
  import { currentInput } from '../lib/settings.svelte';
  import ShapeCard from './ShapeCard.svelte';

  let { startLabel, startDisabled, onStart }: { startLabel: string; startDisabled: boolean; onStart: () => void } = $props();

  /** The chords of this many shapes the mix has yet to bring are marked as next. */
  const COMING = 6;
  const LINES = TREE.filter((c) => c.parent).map((chord) => ({ chord, d: linePath(linePoints(chord)) }));

  let deck = $derived(deckNow());
  let coming = $derived(new Set(chords.loaded ? deck.open().slice(0, COMING) : []));
  const met = (id: string) => deck.cards.has(id);
  const known = (id: string) => deck.progress(id) === 'known';
  /** Met, in the mix soon, or neither. */
  const stateOf = (c: TreeChord) => (c.shapes.some((s) => met(s.shape.id)) ? 'on' : c.shapes.some((s) => coming.has(s.shape)) ? 'next' : 'far');
  let states = $derived(new Map(TREE.map((c) => [c, stateOf(c)])));
  let picked = $derived(pickedChords());

  const about = (c: TreeChord) => {
    const text = ai(`${asShown(c.label)}, ${c.shapes.filter((s) => known(s.shape.id)).length} of ${c.shapes.length} known`);
    return states.get(c) === 'next' ? ai(`${text}, next`) : text;
  };
</script>

{#snippet spot(c: TreeChord, place = '')}
  <button
    class={['chord', states.get(c), place && 'spot']}
    class:picked={picked.includes(c)}
    aria-pressed={picked.includes(c)}
    aria-label={about(c)}
    data-chord={c.id}
    style={place}
    onclick={() => togglePicks([c])}
  >
    {asShown(c.label)}
    <span class="pips" aria-hidden="true">{#each c.shapes as { shape: { id } }}<i class:on={met(id)} class:known={known(id)} class:skipped={isSkipped(id)}></i>{/each}</span>
  </button>
{/snippet}

{#snippet lesson(i: number, place = '')}
  {@const all = TREE.filter((c) => c.lesson === i)}
  {@const on = all.every((c) => picked.includes(c))}
  <button class="lesson" class:picked={on} aria-pressed={on} style={place} onclick={() => togglePicks(all)}>{LESSONS[i]}</button>
{/snippet}

<section class="panel" aria-label={PAGE_LABEL.chords}>
  <div class="picker-head">
    <h2>{PAGE_LABEL.chords}</h2>
    <span class="key">
      <span><i class="known"></i>{ai('Known')}</span>
      <span><i></i>{ai('Learning')}</span>
      {#if [...states.values()].includes('next')}<span><i class="next"></i>{ai('Next')}</span>{/if}
    </span>
  </div>

  <div class="scroll">
    <div class="map" style:width={`${MAP_W}px`} style:height={`${MAP_H}px`}>
      {#each LESSONS as _, i}{@render lesson(i, `left: ${lessonX(i)}px; width: ${CELL_W}px`)}{/each}
      <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} aria-hidden="true">
        {#each ['far', 'next', 'on'] as state}
          {#each LINES as l}{#if states.get(l.chord) === state}<path d={l.d} class={state} />{/if}{/each}
        {/each}
      </svg>
      {#each TREE as c (c.id)}
        {@render spot(c, `left: ${lessonX(c.lesson)}px; top: ${chordY(c.row)}px; width: ${CELL_W}px; height: ${CELL_H}px`)}
      {/each}
    </div>
  </div>

  <div class="lessons">
    {#each LESSONS as name, i}
      <div role="group" aria-label={name}>
        {@render lesson(i)}
        <div class="row">{#each MAP_ORDER.filter((c) => c.lesson === i) as c (c.id)}{@render spot(c)}{/each}</div>
      </div>
    {/each}
  </div>

  {#each picked as c (c.id)}
    <div class="head">
      <h3>{asShown(c.label)}</h3>
      <span class="change">{asShown(chordChange(c))}</span>
      {#if currentInput()}
        {@const on = audio.status === 'running'}
        <button class="primary" disabled={on ? startDisabled : audio.status === 'starting'} onclick={onStart}>{on ? startLabel : AUDIO_LABEL.start}</button>
      {/if}
    </div>
    {#each shapeGroups(c) as g (g.name)}
      {#if g.name}
        {@const ids = g.shapes.map((s) => s.shape.id)}
        {@const off = ids.filter(isSkipped).length}
        <h4>
          <label>
            {g.name}
            <input type="checkbox" class="switch" aria-label={ai(`${asShown(c.label)}, ${g.name}`)} checked={!off} indeterminate={off > 0 && off < ids.length} onchange={(e) => skip(ids, !e.currentTarget.checked)} />
          </label>
        </h4>
      {/if}
      <div class="cards">
        {#each g.shapes as s (s.shape.id)}
          {@const id = s.shape.id}
          <ShapeCard shape={s} met={met(id)} known={known(id)} skipped={isSkipped(id)} onSkip={(on) => skip([id], on)} />
        {/each}
      </div>
    {/each}
  {/each}
</section>

<style>
  section {
    --line: color-mix(in oklab, var(--faint-color) 45%, var(--bg-color));
  }
  .picker-head {
    justify-content: flex-start;
    gap: 0.5rem 1rem;
  }
  .key {
    display: flex;
    gap: 1.25rem;
    margin-left: auto;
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
    pointer-events: none;
  }
  .lesson,
  .lesson:hover {
    background: var(--sub-alt-color);
  }
  .lesson {
    padding: 0 0.75rem;
    font-size: 0.8rem;
    color: var(--sub-color);
  }
  .map .lesson {
    position: absolute;
    top: 0;
    height: 30px;
    padding: 0;
  }
  .lesson:hover {
    color: var(--text-color);
  }
  .lesson.picked,
  .lesson.picked:hover {
    color: var(--bg-color);
    background: color-mix(in oklab, var(--text-color) 90%, var(--bg-color));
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
  .chord.picked,
  .chord.picked:hover {
    --line: color-mix(in oklab, var(--text-color) 65%, var(--bg-color));
    --pip: color-mix(in oklab, var(--main-color) 45%, var(--bg-color));
    border-color: transparent;
    border-style: solid;
    color: var(--bg-color);
    background: color-mix(in oklab, var(--text-color) 90%, var(--bg-color));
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
    border-color: var(--pip, var(--main-color));
    background: none;
  }
  .pips i.known {
    background: var(--pip, var(--main-color));
  }
  .pips i.skipped {
    opacity: 0.3;
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 1.25rem;
    margin: 1.5rem 0 0.8rem;
  }
  .head h3 {
    margin: 0;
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
  .head button {
    min-height: 2.75rem;
    padding: 0 1.5rem;
  }
  h4 {
    margin: 0.75rem 0 0.1rem;
    font-size: 1.1rem;
    font-weight: 400;
  }
  h4 label {
    display: inline-flex;
    align-items: center;
    gap: 0.75rem;
    min-height: 2.75rem;
    cursor: pointer;
  }
  .head + h4 {
    margin-top: 0;
  }
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 15rem), 1fr));
    gap: 0.9rem;
  }
  .lessons {
    display: none;
    flex-direction: column;
    gap: 0.9rem;
    font-size: 0.8rem;
    color: var(--sub-color);
  }
  .lessons .row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin-top: 0.4rem;
  }
  .lessons .lesson {
    min-height: 2.5rem;
  }
  .lessons .chord {
    min-height: 3rem;
    padding: 0 0.6rem;
    font-size: 0.9rem;
  }
  @media (max-width: 760px) {
    .scroll {
      display: none;
    }
    .lessons {
      display: flex;
    }
  }
</style>
