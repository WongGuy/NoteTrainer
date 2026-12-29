<script lang="ts">
  // The chord to play, large, with the next ones smaller after it. When it is
  // done the others move up a place.
  import { ai } from '../../../shared/ai';
  import { fade } from 'svelte/transition';
  import { chordName, type Voicing } from '../../../shared/chordShapes';
  import type { QueueItem } from '../lib/drill';
  import ChordBoard from './ChordBoard.svelte';

  type Item = QueueItem & { voicing: Voicing };

  let {
    tuning,
    queue,
    picked,
    shown,
    byFret,
  }: {
    tuning: readonly number[];
    queue: QueueItem[];
    /** Strings of the current chord already played, and whether it is being shown. */
    picked: readonly number[];
    shown: boolean;
    byFret: boolean;
  } = $props();

  const GAP = 36;
  const SMALL = 0.7;
  const MS = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220;

  let items = $derived(queue.filter((q): q is Item => !!q.voicing));
  let current = $derived(items[0]);

  /** The chord just finished, while it leaves. It stays up to show its last note played. */
  let leaving = $state.raw<Item | null>(null);
  let before: Item | undefined;
  $effect.pre(() => {
    if (before && current && before.id < current.id) {
      const item = before;
      leaving = item;
      setTimeout(() => leaving === item && (leaving = null), MS);
    }
    before = current;
  });

  let width = $state(0);
  /** The current chord's width: all three fit, or on a narrow screen the first two. */
  let big = $derived(width >= 860 ? Math.min(500, (width - 2 * GAP) / (1 + 2 * SMALL)) : Math.min(420, (width - GAP) / (1 + SMALL)));
  const place = (slot: number) => (slot === 0 ? 0 : big + GAP + (slot - 1) * (big * SMALL + GAP));
  /** Name and board, in the board's proportions. */
  let height = $derived(big * 0.93);
  /** The name's size: large, or as large as fits over the neck for a long one (letters are 0.6em wide). */
  const nameSize = ({ voicing, fresh }: Item) => big * Math.min(0.17, 0.86 / (0.6 * chordName(voicing).length + (fresh ? 1.8 : 0)));

  let spoken = $derived.by(() => {
    if (!current) return '';
    const { voicing: v } = current;
    return [chordName(v), ...v.notes.map((n) => (shown ? ai(`${n.label} on fret ${n.fret}`) : n.label))].join(', ');
  });
</script>

<div class="lane" bind:clientWidth={width} style:height={`${height}px`}>
  {#if width}
    {#each leaving ? [leaving, ...items] : items as item (item.id)}
      {@const slot = item.id - current.id}
      {@const now = slot === 0}
      <div
        class="chord"
        class:current={now}
        style:width={`${big}px`}
        style:transform={slot < 0 ? `translateX(${-big / 4}px)` : `translateX(${place(slot)}px) scale(${slot ? SMALL : 1})`}
        style:opacity={slot < 0 ? 0 : 1 - 0.15 * slot}
        style:transition-duration={`${MS}ms`}
        in:fade={{ duration: MS }}
      >
        <div class="name" style:font-size={`${nameSize(item)}px`}>
          {chordName(item.voicing)}
          {#if item.fresh}<span class="new">{ai('New')}</span>{/if}
        </div>
        <ChordBoard
          voicing={item.voicing}
          name={chordName(item.voicing)}
          {tuning}
          {byFret}
          picked={now ? picked : slot < 0 ? item.voicing.notes.map((n) => n.string) : []}
          reveal={now && shown}
        />
      </div>
    {/each}
  {/if}
  <p class="sr" aria-live="polite">{spoken}</p>
</div>

<style>
  .lane {
    position: relative;
    overflow: hidden;
  }
  .chord {
    position: absolute;
    left: 0;
    bottom: 0;
    transform-origin: left bottom;
    transition: transform ease-out, opacity ease-out;
  }
  .name {
    margin: 0 0 0.15em 13%;
    line-height: 1.2;
    white-space: nowrap;
  }
  .new {
    margin-left: 0.3em;
    font-size: 0.55em;
    color: var(--main-color);
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
</style>
