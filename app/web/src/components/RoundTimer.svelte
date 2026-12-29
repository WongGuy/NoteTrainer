<script lang="ts">
  // A running session's clock, how far along it is, and its right and wrong notes.
  import { noteGoal, roundMs } from '../lib/fretboard.svelte';
  import type { RoundLimit } from '../../../shared/types';

  let {
    limit,
    msLeft,
    msPlayed,
    right,
    wrong,
    notes,
    share,
  }: { limit: RoundLimit; msLeft: number; msPlayed: number; right: number; wrong: number; /** Right notes to play, when the limit doesn't say (loops). */ notes?: number; /** How much of it is done, 0..1, when right notes don't say (a review). */ share?: number } = $props();

  /** The time limit; null for notes or endless. */
  let limitMs = $derived(roundMs(limit));
  /** The right notes to play; null for time or endless. */
  let goal = $derived(notes ?? noteGoal(limit));
  let done = $derived(share ?? (goal == null ? null : Math.min(right, goal) / goal));

  /** m:ss; a countdown rounds up, time played rounds down. */
  const clock = (ms: number, up = true) => {
    const s = up ? Math.ceil(ms / 1000) : Math.floor(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
</script>

<div class="timer" role="timer" aria-label={limitMs == null ? 'Time played in the session' : 'Time left in the round'}>
  {#if limitMs == null}
    <span class="clock num">{clock(msPlayed, false)}</span>
    {#if done != null}
      <span class="track"><span class="fill" style:width={`${100 * done}%`}></span></span>
    {/if}
  {:else}
    <span class="clock num">{clock(msLeft)}</span>
    <span class="track"><span class="fill" style:width={`${(100 * msLeft) / limitMs}%`}></span></span>
  {/if}
  <span class="count num"><span class="ok">{right} ✓</span> <span class="no">{wrong} ✗</span></span>
</div>

<style>
  .timer {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    flex: 1;
    max-width: 26rem;
  }
  .clock {
    color: var(--main-color);
    font-size: 2rem;
    font-weight: 400;
    min-width: 4.2rem;
    text-align: right;
  }
  .track {
    flex: 1;
    height: 6px;
    border-radius: 3px;
    background: var(--surface-3);
    overflow: hidden;
  }
  .fill {
    display: block;
    height: 100%;
    background: var(--accent);
    transition: width 0.1s linear;
  }
  .count {
    font-size: 0.95rem;
    white-space: nowrap;
  }
  .count .ok {
    color: var(--good-ink);
  }
  .count .no {
    color: var(--bad-ink);
  }
</style>
