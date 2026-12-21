<script lang="ts">
  import { ai } from '../../../shared/ai';
  import { onMount, untrack } from 'svelte';
  import { audio, setTunerMode, startAudio } from '../lib/audio/engine.svelte';
  import { currentInput, synced } from '../lib/settings.svelte';
  import { pcName } from '../../../shared/theory';
  import TunerTrace, { IN_TUNE_CENTS, type TraceSample } from '../components/TunerTrace.svelte';

  // Smooth the cents needle a little; snap when the note changes.
  let shownCents = $state(0);
  let shownNote = $state<number | null>(null);
  let lastHeard = $state(0);
  /** Graph history; not reactive, the graph redraws every frame. */
  const trace: TraceSample[] = [];

  $effect(() => {
    const p = audio.pitch;
    if (!p || p.freqHz <= 0 || p.clarity < 0.75) return;
    const note = Math.round(p.midi);
    const cents = (p.midi - note) * 100;
    // Untracked: this effect writes these, and must run once per reading, not until they settle.
    untrack(() => {
      if (note !== shownNote) {
        shownNote = note;
        shownCents = cents;
      } else {
        shownCents = shownCents * 0.7 + cents * 0.3;
      }
      trace.push({ t: performance.now(), note, raw: cents, smooth: shownCents });
    });
    lastHeard = performance.now();
  });

  let stale = $state(false);
  onMount(() => {
    void setTunerMode(true);
    const t = setInterval(() => (stale = performance.now() - lastHeard > 1200), 200);
    return () => {
      clearInterval(t);
      void setTunerMode(false);
    };
  });

  let inTune = $derived(Math.abs(shownCents) < IN_TUNE_CENTS);
</script>

<div class="tuner panel">
  {#if audio.status !== 'running'}
    <div class="center">
      {#if currentInput()}
        <button class="primary big" onclick={() => startAudio()} disabled={audio.status === 'starting'}>
          <span class="start-label swap"
            ><span class:off={audio.status === 'starting'}>Start Audio</span
            ><span class:off={audio.status !== 'starting'}>Starting audio...</span></span
          >
          <span class="start-help blank" aria-hidden="true">&nbsp;</span>
        </button>
        {#if audio.status === 'error'}<p class="error">{audio.error}</p>{/if}
      {:else}
        <p>{ai('Choose an input in')} <a href="#/settings">{ai('Settings')}</a> {ai('first.')}</p>
      {/if}
    </div>
  {:else}
    <div class="stack">
    <div class="readout" class:stale>
      <div class="pitch-name">
        {shownNote == null ? '–' : pcName(shownNote)}<span class="pitch-octave">{shownNote == null ? '' : Math.floor(shownNote / 12) - 1}</span>
      </div>
      <div class="scale" aria-hidden="true">
        {#each [-50, -25, 0, 25, 50] as c}
          <span class="tick" class:zero={c === 0} style:left={`${50 + c}%`}><span>{c > 0 ? `+${c}` : c}</span></span>
        {/each}
        {#each [-IN_TUNE_CENTS, IN_TUNE_CENTS] as c}
          <span class="tick in-tune" style:left={`${50 + c}%`}></span>
        {/each}
        <span class="needle" class:good={inTune} style:left={`${50 + Math.max(-50, Math.min(50, shownCents))}%`}></span>
      </div>
      <div class="cents num" role="status">
        {#if shownNote != null}
          {inTune ? ai('✓ In tune') : ai(`${shownCents > 0 ? '+' : ''}${shownCents.toFixed(0)} cents`)}
          <span class="muted">· {audio.pitch && audio.pitch.freqHz > 0 ? audio.pitch.freqHz.toFixed(1) : '–'} Hz</span>
        {:else}
          <span class="muted">{ai('Play a single string')}</span>
        {/if}
      </div>
      <p class="muted">{ai(`A4 = ${synced.settings.a4Hz} Hz (change it in Settings)`)}</p>
    </div>
    <TunerTrace samples={trace} />
    </div>
  {/if}
</div>

<style>
  .tuner {
    min-height: 420px;
    display: grid;
    place-items: center;
  }
  .center {
    text-align: center;
  }
  .stack {
    width: min(640px, 100%);
    display: flex;
    flex-direction: column;
    gap: 2rem;
  }
  .readout {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1.5rem;
    transition: opacity 0.3s;
  }
  .readout.stale {
    opacity: 0.45;
  }
  .pitch-name {
    font-size: clamp(5rem, 14vw, 9rem);
    font-weight: 400;
    line-height: 1;
    letter-spacing: -0.04em;
  }
  .pitch-octave {
    font-size: 0.35em;
    color: var(--ink-2);
    margin-left: 0.1em;
  }
  .scale {
    position: relative;
    width: 100%;
    height: 56px;
    border-bottom: 1px solid var(--axis);
  }
  .tick {
    position: absolute;
    bottom: 0;
    width: 1px;
    height: 14px;
    background: var(--axis);
  }
  .tick.zero {
    height: 22px;
  }
  .tick.in-tune {
    width: 2px;
    margin-left: -1px;
    height: 22px;
    background: var(--good);
  }
  .tick span {
    position: absolute;
    /* From the baseline, so taller ticks keep their label in the same place. */
    bottom: 0;
    transform: translate(-50%, calc(100% + 4px));
    font-size: 0.75rem;
    color: var(--ink-2);
  }
  .needle {
    position: absolute;
    bottom: 0;
    width: 4px;
    height: 52px;
    margin-left: -2px;
    border-radius: 2px;
    background: var(--sub-color);
    transition: left 60ms linear;
  }
  .needle.good {
    background: var(--good);
  }
  .cents {
    font-size: 1.3rem;
    font-weight: 400;
    margin-top: 0.6rem;
  }
  p {
    margin: 0;
  }
</style>
