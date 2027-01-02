<script lang="ts">
  import { ai } from '../../../shared/ai';
  import { onMount } from 'svelte';
  import { askChord, askWays, drillsHear, setRinging } from '../lib/audio/engine.svelte';
  import { account } from '../lib/account.svelte';
  import { chordSettings } from '../lib/settings.svelte';
  import { canStart, chords, endSession, loadHistory, session, setChords, startOrResume, type ChordsResult } from '../lib/chords.svelte';
  import { rootDetail } from '../lib/noteChoices';
  import ChordLane from '../components/ChordLane.svelte';
  import ChordPicks from '../components/ChordPicks.svelte';
  import ChordTree from '../components/ChordTree.svelte';
  import DrillStage from '../components/DrillStage.svelte';
  import GuestNote from '../components/GuestNote.svelte';
  import IntervalBreakdown from '../components/IntervalBreakdown.svelte';
  import RootBySwitch from '../components/RootBySwitch.svelte';
  import RootPicker from '../components/RootPicker.svelte';
  import RoundPicker from '../components/RoundPicker.svelte';
  import RoundResults from '../components/RoundResults.svelte';
  import RoundTimer from '../components/RoundTimer.svelte';
  import { INSTRUMENTS } from '../../../shared/instruments';
  import { TREE } from '../../../shared/chordTree';
  import { CHORD_GOALS } from '../../../shared/types';

  const view = session.view;
  let cfg = $derived(chordSettings());
  let inRound = $derived(chords.phase === 'running');

  let stage = $state<DrillStage>();
  let startLabel = $derived(chords.phase === 'done' ? 'Again' : 'Start');
  let startDisabled = $derived(!inRound && !canStart());

  /** What the session was played with. */
  const details = ({ config: c }: ChordsResult) => [rootDetail(c)];

  onMount(() => {
    session.attach();
    void setRinging(true);
    return () => {
      session.detach();
      void askWays([]);
      void setRinging(false);
    };
  });

  $effect(() => {
    if (!drillsHear()) session.suspend();
  });

  /** The two places the chord may be played, if it has them. */
  let places = $derived(inRound && !view.paused ? view.queue[0]?.places : undefined);
  $effect(() => {
    // Of two places the lower: notes are listened for from there up.
    const v = places?.list[0] ?? (inRound && !view.paused ? view.queue[0]?.voicing : undefined);
    void askChord(v ? v.notes.map((n) => n.midi) : []);
  });
  $effect(() => void askWays(places?.sounds ?? []));

  $effect(() => {
    void account.user;
    if (!account.checking && !account.offline) void loadHistory();
  });
</script>

<div class="page">
  <DrillStage
    bind:this={stage}
    {view}
    started={inRound}
    onStart={startOrResume}
    onTogglePause={() => session.togglePause()}
    onEnd={endSession}
    {startLabel}
    {startDisabled}
    wide={chords.phase === 'done' && chords.summary != null}
  >
    {#snippet intro()}
      {#if chords.phase === 'done' && chords.summary}
        {#key chords.summary}
          <RoundResults
            result={chords.summary}
            details={details(chords.summary)}
            countsTitle={ai('right / wrong')}
            historyTitle={ai('chord history')}
            historyToggle={ai('Toggle chord history')}
          >
            <IntervalBreakdown
              history={chords.summary.kinds}
              names={TREE.map((c) => c.label)}
              title={ai('chord')}
            />
          </RoundResults>
        {/key}
      {/if}
      {#if !inRound}
        <RoundPicker value={cfg} goals={CHORD_GOALS} onChange={(patch) => setChords(patch as Partial<typeof cfg>)} />
        <ChordPicks />
      {/if}
    {/snippet}
    {#snippet prompt()}
      <ChordLane tuning={INSTRUMENTS.guitar.tuning} queue={view.queue} picked={view.picked} shown={view.shown} byFret={cfg.by === 'fret'} />
    {/snippet}
    {#snippet status()}
      <RoundTimer limit={chords.limit} msLeft={chords.msLeft} msPlayed={chords.msPlayed} right={view.correct} wrong={view.wrong} />
    {/snippet}
  </DrillStage>

  {#if chords.loadError}
    <p class="error" role="alert">{chords.loadError}</p>
  {/if}

  {#if !inRound}
    <div class="root">
      <RootBySwitch value={cfg.by} onChange={(by) => setChords({ by })} />
      <RootPicker value={cfg} onChange={setChords} />
    </div>
    <ChordTree {startLabel} {startDisabled} onStart={() => void stage?.begin()} />
  {/if}

  {#if !account.user && !account.checking}<GuestNote />{/if}
</div>

<style>
  .page {
    display: flex;
    flex-direction: column;
    gap: 2rem;
  }
  .root {
    display: grid;
    justify-items: center;
    gap: 1rem;
    width: 100%;
    max-width: 50rem;
    margin: 0 auto;
  }
  .root > :global(section) {
    width: 100%;
  }
</style>
