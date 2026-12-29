<script lang="ts">
  // What ends the next session (time, notes or nothing) and how long it is, above
  // Start. Whatever else a drill sets there goes to the left of them.
  import type { Snippet } from 'svelte';
  import { ai } from '../../../shared/ai';
  import { LOOP_COUNTS, NOTE_COUNTS, ROUND_GOALS, ROUND_LENGTHS, roundLimit, type RoundChoice, type RoundGoal } from '../../../shared/types';

  let {
    value,
    onChange,
    goals = ROUND_GOALS,
    review,
    children,
  }: {
    value: RoundChoice;
    onChange: (patch: RoundChoice) => void;
    goals?: readonly RoundGoal[];
    /** How long a review would be, shown beside it. */
    review?: string;
    children?: Snippet;
  } = $props();

  const GOAL_LABEL: Record<RoundGoal, string> = { learn: 'Learn', time: 'Time', notes: 'Notes', endless: 'Endless', loops: ai('Loops'), review: ai('Review') };
  /** How the next round will end. */
  let next = $derived(roundLimit(value));
</script>

<div class="top">
  <span class="left">{@render children?.()}</span>
  <span class="seg mid" role="group" aria-label="Session ends by">
    {#each goals as g}
      <button class:sel={next.goal === g} aria-pressed={next.goal === g} onclick={() => onChange({ goal: g })}>{GOAL_LABEL[g]}</button>
    {/each}
  </span>
  {#if next.goal === 'time'}
    <span class="seg right" role="group" aria-label="Session length in minutes">
      {#each ROUND_LENGTHS as l}
        <button class:sel={next.length === l} aria-pressed={next.length === l} onclick={() => onChange({ length: l })}>{l}</button>
      {/each}
    </span>
  {:else if next.goal === 'notes'}
    <span class="seg right" role="group" aria-label="Session length in notes">
      {#each NOTE_COUNTS as n}
        <button class:sel={next.length === n} aria-pressed={next.length === n} onclick={() => onChange({ notes: n })}>{n}</button>
      {/each}
    </span>
  {:else if next.goal === 'loops'}
    <span class="seg right" role="group" aria-label={ai('Session length in loops')}>
      {#each LOOP_COUNTS as n}
        <button class:sel={next.length === n} aria-pressed={next.length === n} onclick={() => onChange({ loops: n })}>{n}</button>
      {/each}
    </span>
  {:else if next.goal === 'review' && review}
    <span class="right num review">{review}</span>
  {/if}
</div>

<style>
  /* The goal bar stays centered above Start; the bars beside it come and go without moving it. */
  .top {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    column-gap: 1.6rem;
  }
  .top .left {
    grid-column: 1;
    justify-self: end;
    display: flex;
    gap: 1.6rem;
  }
  .top .mid {
    grid-column: 2;
  }
  .top .right {
    grid-column: 3;
    justify-self: start;
  }
  .review {
    color: var(--sub-color);
    font-size: 0.9rem;
    white-space: nowrap;
  }
  @media (max-width: 620px) {
    .top {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      row-gap: 0.6rem;
    }
  }
</style>
