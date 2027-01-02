<script lang="ts">
  import { ai } from '../../../shared/ai';
  import { onMount } from 'svelte';
  import { drillsHear } from '../lib/audio/engine.svelte';
  import { account } from '../lib/account.svelte';
  import { instrument, intervalSettings } from '../lib/settings.svelte';
  import { drill, endSession, loadHistory, session, setIntervals, startOrResume, type IntervalsResult } from '../lib/intervals.svelte';
  import { INTERVAL_PRESET_LABEL, intervalPreset, rootDetail } from '../lib/noteChoices';
  import { OCTAVE_LABEL } from '../lib/labels';
  import DrillStage from '../components/DrillStage.svelte';
  import RoundPicker from '../components/RoundPicker.svelte';
  import RoundTimer from '../components/RoundTimer.svelte';
  import RoundResults from '../components/RoundResults.svelte';
  import IntervalBoard from '../components/IntervalBoard.svelte';
  import IntervalTab from '../components/IntervalTab.svelte';
  import IntervalBreakdown from '../components/IntervalBreakdown.svelte';
  import RootBySwitch from '../components/RootBySwitch.svelte';
  import RootPicker from '../components/RootPicker.svelte';
  import IntervalsPicker from '../components/IntervalsPicker.svelte';
  import GuestNote from '../components/GuestNote.svelte';
  import { INSTRUMENTS } from '../../../shared/instruments';
  import { fourthsFret } from '../../../shared/intervals';
  import { INTERVAL_GOALS } from '../../../shared/types';
  import { asShown } from '../../../shared/theory';

  const view = session.view;
  let cfg = $derived(intervalSettings());
  let inRound = $derived(drill.phase === 'running');
  let now = $derived(view.queue[0]);

  let startLabel = $derived(drill.phase === 'done' ? 'Again' : 'Start');

  /** What the round was played with. */
  function details({ config: c }: IntervalsResult): string[] {
    const preset = intervalPreset(c.intervals);
    return [
      rootDetail(c),
      ai(`${preset ? INTERVAL_PRESET_LABEL[preset].toLowerCase() : c.intervals.length} intervals`),
    ];
  }

  onMount(() => {
    session.attach();
    return () => session.detach();
  });

  $effect(() => {
    if (!drillsHear()) session.suspend();
  });

  $effect(() => {
    void account.user;
    if (!account.checking && !account.offline) void loadHistory();
  });
</script>

<div class="page">
  <DrillStage
    {view}
    started={inRound}
    onStart={startOrResume}
    onTogglePause={() => session.togglePause()}
    onEnd={endSession}
    {startLabel}
    wide={drill.phase === 'done' && drill.summary != null}
  >
    {#snippet intro()}
      {#if drill.phase === 'done' && drill.summary}
        {#key drill.summary}
          <RoundResults
            result={drill.summary}
            details={details(drill.summary)}
            outsideWord={OCTAVE_LABEL.count}
            countsTitle={OCTAVE_LABEL.counts}
          >
            <IntervalBreakdown history={drill.summary.history} />
          </RoundResults>
        {/key}
      {/if}
      {#if !inRound}
        <RoundPicker value={cfg} goals={INTERVAL_GOALS} onChange={setIntervals}>
          <RootBySwitch value={cfg.by} onChange={(by) => setIntervals({ by })} />
        </RoundPicker>
      {/if}
    {/snippet}
    {#snippet prompt()}
      {#if drill.limit.goal !== 'learn'}
        <IntervalTab
          tuning={INSTRUMENTS[instrument()].tuning}
          queue={view.queue}
          label={({ at, root }) => (cfg.by === 'fret' ? String(at.from.fret) : asShown(root))}
          leadPlayed={view.leadPlayed}
          missed={view.missed}
        />
      {:else if now?.at}
        <!-- Learn is about the shapes, so it shows them on the neck. -->
        <div class="prompt">
          <IntervalBoard
            tuning={INSTRUMENTS[instrument()].tuning}
            root={now.at.from}
            label={cfg.by === 'fret' ? String(now.at.from.fret) : asShown(now.root)}
            answer={now.at.answer}
            fourths={fourthsFret(now.at)}
            due={!view.leadPlayed}
            reveal
          />
          <span class="interval" aria-live="polite">{asShown(now.tones[0])}</span>
        </div>
      {/if}
    {/snippet}
    {#snippet status()}
      <RoundTimer limit={drill.limit} msLeft={drill.msLeft} msPlayed={drill.msPlayed} right={view.correct} wrong={view.wrong} />
    {/snippet}
  </DrillStage>

  {#if drill.loadError}
    <p class="error" role="alert">{drill.loadError}</p>
  {/if}

  {#if !inRound}
    <div class="pickers">
      <RootPicker value={cfg} onChange={setIntervals} />
      <section class="panel" aria-label="Intervals">
        <IntervalsPicker title="Intervals" intervals={cfg.intervals} onChange={(intervals) => setIntervals({ intervals })} />
      </section>
    </div>
  {/if}

  {#if !account.user && !account.checking}<GuestNote />{/if}
</div>

<style>
  .page {
    display: flex;
    flex-direction: column;
    gap: 2rem;
  }
  .prompt {
    width: 100%;
    max-width: 52rem;
    margin: 0 auto;
    text-align: center;
  }
  .interval {
    display: block;
    margin-top: 1rem;
    font-size: 4.5rem;
    line-height: 1.1;
  }
  .pickers {
    display: flex;
    flex-direction: column;
    gap: 2rem;
    width: 100%;
    max-width: 50rem;
    margin: 0 auto;
  }
</style>
