<script lang="ts">
  // The chord to play, large, with the next ones smaller after it. When it is
  // done the others move up a place. One with many ways to play it starts as an
  // empty neck.
  import { ai } from '../../../shared/ai';
  import { fade } from 'svelte/transition';
  import type { Voicing } from '../../../shared/chordShapes';
  import { asShown } from '../../../shared/theory';
  import { itemName, type QueueItem } from '../lib/drill';
  import ChordBoard from './ChordBoard.svelte';

  let {
    tuning,
    queue,
    picked,
    shown,
    byFret,
    lastWay,
  }: {
    tuning: readonly number[];
    queue: QueueItem[];
    /** Strings of the current chord already played, and whether it is being shown. */
    picked: readonly number[];
    shown: boolean;
    /** Say where on the neck the chords are. One being shown always does. */
    byFret: boolean;
    /** How the last chord was played, if that was the player's choice. */
    lastWay?: Voicing | null;
  } = $props();

  const GAP = 36;
  const SMALL = 0.7;
  const MS = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220;

  let items = $derived(queue.filter((q) => q.voicing || q.ways));
  let current = $derived(items[0]);

  /** The chord just finished, while it leaves. It stays up to show its last note played. */
  let leaving = $state.raw<QueueItem | null>(null);
  let before: QueueItem | undefined;
  $effect.pre(() => {
    if (before && current && before.id < current.id) {
      const item = before.ways ? { ...before, voicing: lastWay ?? before.voicing } : before;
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
  const shownName = (item: QueueItem) => asShown(itemName(item));
  const nameSize = (item: QueueItem) => big * Math.min(0.17, 0.86 / (0.6 * shownName(item).length + (item.fresh ? 1.8 : 0)));

  let spoken = $derived.by(() => {
    if (!current) return '';
    const notes = current.ways && !shown ? [] : (current.voicing?.notes ?? []);
    const rootString = byFret && !current.ways && current.voicing?.shape.rootPlayed ? current.voicing.shape.rootString : 0;
    return [shownName(current), ...notes.map(({ string, label, fret }) => (shown || string === rootString ? ai(`${asShown(label)} on fret ${fret}`) : asShown(label)))].join(', ');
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
          {shownName(item)}
          {#if item.fresh}<span class="new">{ai('New')}</span>{/if}
        </div>
        <ChordBoard
          voicing={item.voicing}
          name={shownName(item)}
          {tuning}
          byFret={byFret || (now && shown)}
          rootFirst={byFret && !item.ways}
          open={!!item.ways}
          picked={now ? picked : slot < 0 && item.voicing ? item.voicing.notes.map((n) => n.string) : []}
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
