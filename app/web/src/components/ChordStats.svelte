<script lang="ts">
  // The Stats page's Chords view: every shape of a lesson, a column per chord, in the
  // order they are taught. Known ones are bright, those being learned outlined. The
  // shape hovered or selected shows in full below, with its stats.
  import { ai } from '../../../shared/ai';
  import { loneShape, shapeName } from '../../../shared/chordShapes';
  import { TREE } from '../../../shared/chordTree';
  import { chordStats } from '../../../shared/chordSrs';
  import { INSTRUMENTS } from '../../../shared/instruments';
  import { asShown } from '../../../shared/theory';
  import { account } from '../lib/account.svelte';
  import { chordTries, chords, deckNow, loadHistory } from '../lib/chords.svelte';
  import { acc, npm } from '../lib/heat';
  import { PAGE_LABEL } from '../lib/labels';
  import ChordBoard from './ChordBoard.svelte';
  import ChordGlyph from './ChordGlyph.svelte';

  let { lesson, pinned = $bindable(null) }: { lesson: number; /** The shape selected. The page lets it go on a click elsewhere. */ pinned?: string | null } = $props();

  const { tuning } = INSTRUMENTS.guitar;
  const STATE = { known: ai('known'), learning: ai('being learned'), new: ai('not started') };

  $effect(() => {
    void account.user;
    if (!account.checking && !account.offline) void loadHistory();
  });
  $effect(() => {
    void lesson;
    pinned = null;
  });

  let deck = $derived(deckNow());
  let list = $derived(TREE.filter((c) => c.lesson === lesson));
  let stats = $derived(chordStats(chordTries()));
  let hovered = $state<string | null>(null);
  let shown = $derived.by(() => {
    const id = pinned ?? hovered;
    const chord = list.find((c) => c.shapes.some((s) => s.shape.id === id));
    const shape = chord?.shapes.find((s) => s.shape.id === id)?.shape;
    return chord && shape ? { shape, name: asShown(shapeName(shape) || chord.label), stats: stats.get(shape.id), card: deck.cards.get(shape.id) } : null;
  });
  const days = (n: number) => (n <= 0 ? ai('Today') : ai(`${n} d`));
</script>

<section class="panel" aria-label={PAGE_LABEL.chords}>
  <div class="sheet" class:many={list.length > 8}>
    {#each list as { id, label, shapes } (id)}
      <div class="col">
        <span class="type">{asShown(label)}</span>
        {#each shapes as { shape: s }, i (s.id)}
          {@const state = deck.progress(s.id)}
          <button
            class={state}
            class:shown={shown?.shape === s}
            aria-pressed={pinned === s.id}
            aria-label={ai(`${asShown(label)} shape ${i + 1}, ${STATE[state]}`)}
            data-shape={s.id}
            onpointerenter={() => (hovered = s.id)}
            onpointerleave={() => (hovered = null)}
            onfocus={() => (hovered = s.id)}
            onblur={() => (hovered = null)}
            onclick={() => (pinned = pinned === s.id ? null : s.id)}><ChordGlyph shape={s} /></button
          >
        {/each}
      </div>
    {/each}
  </div>
  <!-- With no shape to show, its place is kept, so nothing moves when there is one. -->
  <div class="detail">
    {#if shown}
      <div class="board"><ChordBoard voicing={loneShape(shown.shape, tuning)} name={shown.name} {tuning} reveal /></div>
      <div class="about">
        <span class="name">{shown.name}</span>
        <div class="tiles num">
          <div class="tile"><span class="v">{shown.stats ? npm(shown.stats.meanMs) : '–'}</span><span class="k">{ai('notes/min')}</span></div>
          <div class="tile"><span class="v">{shown.stats ? acc(shown.stats.errorRate) : '–'}</span><span class="k">{ai('accuracy')}</span></div>
          <div class="tile"><span class="v">{shown.stats?.total ?? 0}</span><span class="k">{ai('tries')}</span></div>
          <div class="tile"><span class="v">{shown.card ? days(shown.card.due - deck.day) : '–'}</span><span class="k">{ai('due')}</span></div>
        </div>
      </div>
    {/if}
  </div>
</section>
{#if chords.loadError && !account.offline}<p class="error" role="alert">{chords.loadError}</p>{/if}

<style>
  .sheet {
    display: flex;
    justify-content: safe center;
    gap: 0.25rem 1.5rem;
    padding: 0.8rem;
    background: var(--sub-alt-color);
    border-radius: var(--roundness);
    overflow-x: auto;
  }
  .sheet.many {
    justify-content: space-between;
    column-gap: 0.1rem;
  }
  .col {
    flex: 0 0 7rem;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.3rem;
  }
  .many .col {
    flex: 1 0 4.4rem;
    max-width: 5.4rem;
  }
  .type {
    font-size: 0.8rem;
    color: var(--sub-color);
    white-space: nowrap;
  }
  button {
    display: block;
    width: 100%;
    padding: 0.15rem;
    background: transparent;
    border-radius: 4px;
  }
  button.new :global(svg) {
    opacity: 0.3;
  }
  button.learning {
    box-shadow: inset 0 0 0 2px var(--main-color);
  }
  .sheet button.shown,
  .sheet button:hover,
  .sheet button[aria-pressed='true'] {
    color: var(--text-color);
    background: color-mix(in srgb, var(--text-color) 14%, transparent);
  }
  button.shown :global(svg) {
    opacity: 1;
  }
  .detail {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 2.5rem;
    min-height: 14rem;
    margin-top: 1.2rem;
  }
  .board {
    width: 20rem;
    flex: none;
  }
  .about {
    display: flex;
    flex-direction: column;
    gap: 1.2rem;
    width: 28rem;
  }
  .name {
    font-size: 2.6rem;
    line-height: 1;
  }
  .tiles {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 0.75rem;
  }
  .tile {
    min-width: 0;
  }
  .tile .k {
    font-size: 0.85rem;
  }
  @media (max-width: 900px) {
    .detail {
      flex-direction: column;
      gap: 1rem;
      min-height: 26rem;
    }
    .board,
    .about {
      width: 100%;
      max-width: 24rem;
    }
  }
</style>
