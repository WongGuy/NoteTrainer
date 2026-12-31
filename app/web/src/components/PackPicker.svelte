<script lang="ts">
  // The chord pack to learn, and how far along its chords are: a square per shape,
  // filled once known and outlined while it is being learned. Hovering one shows the shape.
  import { ai } from '../../../shared/ai';
  import { PACK_CHORDS, loneShape, shapeName, type ChordPack, type ChordShape } from '../../../shared/chordShapes';
  import type { ChordDeck } from '../../../shared/chordSrs';
  import { INSTRUMENTS } from '../../../shared/instruments';
  import { PAGE_LABEL } from '../lib/labels';
  import ChordBoard from './ChordBoard.svelte';
  import PackSwitch from './PackSwitch.svelte';

  let { pack, deck, onChange }: { pack: ChordPack; /** Missing: not loaded yet. */ deck?: ChordDeck; onChange: (pack: ChordPack) => void } = $props();

  const { tuning } = INSTRUMENTS.guitar;
  /** Room kept between the tip and the window's edges. */
  const GAP = 6;

  /** The shape hovered, and where its square and its chord are in the window. */
  let hovered = $state<{ shape: ChordShape; at: DOMRect; chord: DOMRect } | null>(null);
  const hover = (shape: ChordShape, pip: HTMLElement) =>
    (hovered = { shape, at: pip.getBoundingClientRect(), chord: pip.closest('.kind')!.getBoundingClientRect() });
  let tipW = $state(0);
  let tipH = $state(0);
  /** Under the square, or above the chord's name where there's no room, and never past the window's sides. */
  let place = $derived.by(() => {
    if (!hovered) return null;
    const { at, chord } = hovered;
    const left = at.left + at.width / 2 - tipW / 2;
    const fits = at.bottom + tipH + GAP <= window.innerHeight;
    return {
      left: Math.max(GAP, Math.min(left, document.documentElement.clientWidth - GAP - tipW)),
      top: fits ? at.bottom : chord.top - tipH,
    };
  });
</script>

<svelte:window onscroll={() => (hovered = null)} />

<section class="panel" aria-label={PAGE_LABEL.chords}>
  <div class="picker-head">
    <h2>{PAGE_LABEL.chords}</h2>
    <PackSwitch {pack} {onChange} small />
  </div>
  <div class="picks kinds" class:many={PACK_CHORDS[pack].length > 8}>
    {#each PACK_CHORDS[pack] as { type, shapes }}
      {@const known = shapes.filter((s) => deck?.progress(s.id) === 'known').length}
      <div class="kind">
        <span>{type}</span>
        <span class="pips" role="img" aria-label={ai(`${known} of ${shapes.length} known`)}>
          {#each shapes as s (s.id)}
            <span
              class="pip"
              role="presentation"
              onpointerenter={(e) => hover(s, e.currentTarget)}
              onpointerleave={() => (hovered = null)}><i class={deck?.progress(s.id) ?? 'new'}></i></span
            >
          {/each}
        </span>
      </div>
    {/each}
  </div>
  {#if hovered && place}
    {@const name = shapeName(hovered.shape)}
    <div class="tip" style:left={`${place.left}px`} style:top={`${place.top}px`} bind:offsetWidth={tipW} bind:offsetHeight={tipH} aria-hidden="true">
      {#if name !== hovered.shape.type}<strong>{name}</strong>{/if}
      <div class="board"><ChordBoard voicing={loneShape(hovered.shape, tuning)} {name} {tuning} reveal /></div>
    </div>
  {/if}
</section>

<style>
  .kinds {
    grid-template-columns: repeat(auto-fit, minmax(5rem, 1fr));
  }
  .kinds.many {
    grid-template-columns: repeat(4, 1fr);
  }
  .kind {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.2rem;
    padding: 0.55rem 0.25rem 0.35rem;
    font-size: 0.9rem;
    color: var(--sub-color);
  }
  .pips {
    display: flex;
  }
  /* Squares are small: the space around each is its too, so moving along them never falls between two. */
  .pip {
    padding: 0.25rem 1.5px;
  }
  .pip:hover i {
    outline: 1px solid var(--text-color);
    outline-offset: 1px;
  }
  .pips i {
    display: block;
    width: 9px;
    height: 9px;
    border-radius: 2px;
    background: color-mix(in oklab, var(--faint-color) 40%, var(--sub-alt-color));
  }
  .pips i.known {
    background: var(--main-color);
  }
  .pips i.learning {
    background: none;
    box-shadow: inset 0 0 0 2px var(--main-color);
  }
  .tip {
    position: fixed;
    z-index: 10;
    width: 15rem;
    padding: 0.5rem 0.6rem;
    background: var(--surface-3);
    border: 1px solid var(--faint-color);
    border-radius: 6px;
    box-shadow: 0 4px 16px color-mix(in srgb, var(--bg-color) 60%, transparent);
    font-size: 0.9rem;
    text-align: center;
    pointer-events: none;
  }
  /* The board keeps room for a fret number, which a shape alone doesn't have. */
  .board {
    margin-bottom: -1rem;
  }
</style>
