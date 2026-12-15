<script lang="ts">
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
    <div class="tile"><span class="v num">{practice.correct}</span><span class="k">Correct</span></div>
    <div class="tile"><span class="v num">{practice.wrong}</span><span class="k">Wrong</span></div>
    <div class="tile"><span class="v num">{accuracy == null ? '–' : `${accuracy}%`}</span><span class="k">Accuracy</span></div>
    <div class="tile"><span class="v num">{secs(practice.medianMs)}</span><span class="k">Median s</span></div>
    <div class="tile"><span class="v num">{secs(practice.lastMs)}</span><span class="k">Last s</span></div>
    <button class="ghost" onclick={() => chords.resetSession()}>Reset session</button>
    {#if !account.user && !account.checking}
      <span class="guest-note muted">Guest: stats last until you close this tab. <a href="#/login">Sign in</a> to keep them.</span>
    {/if}
  </div>

  <div class="pickers">
    <section class="panel" aria-label="Roots">
      <RootsPicker roots={synced.settings.drill.roots} onChange={(roots) => setDrill({ ...synced.settings.drill, roots })} />
    </section>
    <section class="panel" aria-label="Tones">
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
    gap: 1rem;
  }
  .session {
    display: flex;
    gap: 0.75rem;
    align-items: center;
    flex-wrap: wrap;
  }
  .tile {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 0.6rem 1rem;
    display: flex;
    flex-direction: column;
    min-width: 7rem;
  }
  .tile .v {
    font-size: 1.6rem;
    font-weight: 700;
  }
  .tile .k {
    font-size: 0.8rem;
    color: var(--ink-2);
  }
  .pickers {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1rem;
    align-items: start;
  }
  @media (max-width: 900px) {
    .pickers {
      grid-template-columns: 1fr;
    }
  }
</style>
