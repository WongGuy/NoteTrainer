<script lang="ts">
  import { ai } from '../../../shared/ai';
  import { onMount } from 'svelte';
  import { audio } from '../lib/audio/engine.svelte';
  import { synced } from '../lib/settings.svelte';
  import { chords, practice, setDrill, syncDrillFromSettings } from '../lib/practice.svelte';
  import DrillStage from '../components/DrillStage.svelte';
  import RootsPicker from '../components/RootsPicker.svelte';
  import TonesPicker from '../components/TonesPicker.svelte';
  import { account } from '../lib/account.svelte';

  const secs = (ms: number | null) => (ms == null ? '–' : (ms / 1000).toFixed(2));
  let accuracy = $derived(
    practice.correct + practice.wrong ? Math.round((100 * practice.correct) / (practice.correct + practice.wrong)) : null,
  );

  onMount(() => {
    chords.attach();
    syncDrillFromSettings();
    return () => chords.detach();
  });

  $effect(() => {
    if (audio.status !== 'running') chords.suspend();
  });
</script>

<div class="practice">
  <DrillStage
    view={practice}
    started={practice.started}
    onStart={() => chords.start()}
    onTogglePause={() => chords.togglePause()}
  />

  <div class="session">
    <div class="tile"><span class="v num">{practice.correct}</span><span class="k">{ai('Correct')}</span></div>
    <div class="tile"><span class="v num">{practice.wrong}</span><span class="k">{ai('Wrong')}</span></div>
    <div class="tile"><span class="v num">{accuracy == null ? '–' : `${accuracy}%`}</span><span class="k">{ai('Accuracy')}</span></div>
    <div class="tile"><span class="v num">{secs(practice.medianMs)}</span><span class="k">{ai('Median s')}</span></div>
    <div class="tile"><span class="v num">{secs(practice.lastMs)}</span><span class="k">{ai('Last s')}</span></div>
    <button class="ghost" onclick={() => chords.resetSession()}>{ai('Reset session')}</button>
    {#if !account.user && !account.checking}
      <span class="guest-note muted"
        >{ai('Guest: stats last until you close this tab.')} <a href="#/account">{ai('Sign in')}</a> {ai('to keep them.')}</span
      >
    {/if}
  </div>

  <div class="pickers">
    <section class="panel" aria-label={ai('Roots')}>
      <RootsPicker roots={synced.settings.drill.roots} onChange={(roots) => setDrill({ ...synced.settings.drill, roots })} />
    </section>
    <section class="panel" aria-label={ai('Tones')}>
      <TonesPicker
        intervals={synced.settings.drill.intervals}
        order={synced.settings.drill.order ?? 'ascending'}
        onChange={(intervals) => setDrill({ ...synced.settings.drill, intervals })}
        onOrder={(order) => setDrill({ ...synced.settings.drill, order })}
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
