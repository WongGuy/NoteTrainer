<script lang="ts">
  import { ai } from '../../../shared/ai';
  import { chordName } from '../../../shared/chordShapes';
  import { asShown } from '../../../shared/theory';
  import ChordBoard from '../../../web/src/components/ChordBoard.svelte';
  import Meter from '../../../web/src/components/Meter.svelte';
  import type { Style } from '../types';
  import { COUNTS, findInputs, listen, next, rec, redo, skip, start, stop, tuning } from './state.svelte';

  const STYLE: Record<Style, string> = { one: ai('One by one, let ring'), roll: ai('Quickly, low to high, let ring'), strum: ai('Strum') };

  let ask = $derived(rec.plan[rec.at]);
  let recording = $derived(rec.phase === 'silence' || rec.phase === 'playing');
  void findInputs();

  function onkeydown(e: KeyboardEvent) {
    if (e.repeat || e.target instanceof HTMLSelectElement) return;
    if (e.code === 'Space') {
      e.preventDefault(); // or it presses the button last clicked
      if (rec.phase === 'playing') next();
      else if (!recording) void start();
    } else if (e.code === 'Backspace') redo();
    else if (e.code === 'KeyS') skip();
  }
</script>

<svelte:window {onkeydown} onbeforeunload={(e) => recording && e.preventDefault()} />

<main>
  <div class="bar">
    <Meter levelDb={rec.levelDb} width={220} />
    {#if rec.clipped}<span class="error">{ai('Clipped: turn the input down')}</span>{/if}
    {#if recording}
      <span class="num">{rec.at + 1} / {rec.plan.length}</span>
      <button class="ghost" onclick={() => stop()}>{ai('End')}</button>
    {/if}
  </div>
  {#if rec.error}<p class="error" role="alert">{rec.error}</p>{/if}

  {#if rec.phase === 'silence'}
    <h1>{ai('Mute the strings')}</h1>
  {:else if rec.phase === 'playing'}
    <p class="style">{STYLE[ask.style]}</p>
    <h1>{asShown(chordName(ask.voicing))}</h1>
    <div class="board">
      <ChordBoard
        voicing={ask.voicing}
        name={asShown(chordName(ask.voicing))}
        {tuning}
        byFret
        reveal
        order={ask.style === 'strum' ? undefined : ask.order}
      />
    </div>
    <div class="row">
      <button onclick={redo}>{ai('Redo')}<small>⌫</small></button>
      <button onclick={skip}>{ai('Skip')}<small>S</small></button>
      <button onclick={next}>{ai('Next')}<small>⎵</small></button>
    </div>
  {:else}
    {#if rec.phase === 'done'}
      <h1>{ai(`${rec.kept} chords saved`)}</h1>
      <code>app/chord-recordings/{rec.folder}</code>
    {/if}
    <div class="row">
      <select aria-label={ai('Input device')} bind:value={rec.deviceId} onchange={listen}>
        {#each rec.devices as d (d.deviceId)}<option value={d.deviceId}>{d.label}</option>{/each}
      </select>
      <div class="seg" role="group" aria-label={ai('Channel')}>
        {#each [ai('Left / 1'), ai('Right / 2')] as label, i}
          <button class:sel={rec.channel === i} aria-pressed={rec.channel === i} onclick={() => ((rec.channel = i), listen())}>{label}</button>
        {/each}
      </div>
    </div>
    <div class="row">
      <div class="seg" role="group" aria-label={ai('Chords')}>
        {#each COUNTS as n}<button class:sel={rec.count === n} aria-pressed={rec.count === n} onclick={() => (rec.count = n)}>{n}</button>{/each}
      </div>
      <span class="muted">{ai('chords')}</span>
    </div>
    <button class="big primary" disabled={!rec.listening} onclick={start}><span class="start-label">{ai('Record')}</span></button>
  {/if}
</main>

<style>
  main {
    max-width: 760px;
    margin: 0 auto;
    padding: 2rem;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 1rem;
  }
  .bar,
  .row {
    display: flex;
    align-items: center;
    gap: 1rem;
  }
  h1 {
    font-size: 3rem;
    line-height: 1.2;
  }
  p {
    margin: 0;
  }
  .style {
    font-size: 1.4rem;
    color: var(--main-color);
  }
  .board {
    width: 100%;
  }
  small {
    opacity: 0.6;
  }
</style>
