<script lang="ts">
  import { ai } from '../../../shared/ai';
  import { onMount } from 'svelte';
  import { drillsHear } from '../lib/audio/engine.svelte';
  import { drillSettings } from '../lib/settings.svelte';
  import { chords, endSession, practice, setDrill, startOrResume, syncDrillFromSettings } from '../lib/practice.svelte';
  import DrillStage from '../components/DrillStage.svelte';
  import ChordModeSwitch from '../components/ChordModeSwitch.svelte';
  import RootsPicker from '../components/RootsPicker.svelte';
  import TonesPicker from '../components/TonesPicker.svelte';
  import { account } from '../lib/account.svelte';

  const secs = (ms: number | null) => (ms == null ? '–' : (ms / 1000).toFixed(2));
  let drill = $derived(drillSettings().drill);
  let accuracy = $derived(
    practice.correct + practice.wrong ? Math.round((100 * practice.correct) / (practice.correct + practice.wrong)) : null,
  );

  onMount(() => {
    chords.attach();
    syncDrillFromSettings();
    return () => chords.detach();
  });

  $effect(() => {
    if (!drillsHear()) chords.suspend();
  });
</script>

<div class="practice">
  <DrillStage
    view={practice}
    started={practice.started}
    onStart={startOrResume}
    onTogglePause={() => chords.togglePause()}
    onEnd={endSession}
  >
    {#snippet intro()}
      {#if !practice.started}<ChordModeSwitch />{/if}
    {/snippet}
  </DrillStage>

  <div class="session">
    <div class="tile"><span class="v num">{practice.correct}</span><span class="k">Correct</span></div>
    <div class="tile"><span class="v num">{practice.wrong}</span><span class="k">Wrong</span></div>
    <div class="tile"><span class="v num">{accuracy == null ? '–' : `${accuracy}%`}</span><span class="k">Accuracy</span></div>
    <div class="tile"><span class="v num">{secs(practice.medianMs)}</span><span class="k">Median (s)</span></div>
    <div class="tile"><span class="v num">{secs(practice.lastMs)}</span><span class="k">Last (s)</span></div>
    <button class="ghost" onclick={() => chords.resetSession()}>{ai('Reset session')}</button>
    {#if !account.user && !account.checking}
      <span class="guest-note muted"
        >{ai('Guest: stats last until you close this tab.')} <a href="#/login">Sign in</a> {ai('to keep them.')}</span
      >
    {/if}
  </div>

  <div class="pickers">
    <section class="panel" aria-label="Roots">
      <RootsPicker roots={drill.roots} onChange={(roots) => setDrill({ ...drill, roots })} />
    </section>
    <section class="panel" aria-label="Tones">
      <TonesPicker
        intervals={drill.intervals}
        order={drill.order ?? 'ascending'}
        onChange={(intervals) => setDrill({ ...drill, intervals })}
        onOrder={(order) => setDrill({ ...drill, order })}
      />
    </section>
  </div>
</div>

<style>
  .guest-note {
    font-size: 0.85rem;
    margin-left: auto;
  }
  .practice {
    display: flex;
    flex-direction: column;
    gap: 2rem;
  }
  .session {
    display: flex;
    gap: 0.75rem 2rem;
    align-items: center;
    flex-wrap: wrap;
  }
  .pickers {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 2rem 4rem;
    align-items: start;
  }
  @media (max-width: 900px) {
    .pickers {
      grid-template-columns: 1fr;
    }
  }
</style>
