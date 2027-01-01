<script lang="ts">
  import { ai } from '../../../shared/ai';
  import { onMount } from 'svelte';
  import { askChord, askWays, drillsHear, setRinging } from '../lib/audio/engine.svelte';
  import { account } from '../lib/account.svelte';
  import { chordSettings } from '../lib/settings.svelte';
  import { canStart, chords, dueToday, endSession, loadHistory, packDeck, session, setChords, startOrResume, type ChordsResult } from '../lib/chords.svelte';
  import { rootDetail } from '../lib/noteChoices';
  import { PACK_LABEL } from '../lib/labels';
  import ChordLane from '../components/ChordLane.svelte';
  import DrillStage from '../components/DrillStage.svelte';
  import GuestNote from '../components/GuestNote.svelte';
  import IntervalBreakdown from '../components/IntervalBreakdown.svelte';
  import PackPicker from '../components/PackPicker.svelte';
  import RootBySwitch from '../components/RootBySwitch.svelte';
  import RootPicker from '../components/RootPicker.svelte';
  import RoundPicker from '../components/RoundPicker.svelte';
  import RoundResults from '../components/RoundResults.svelte';
  import RoundTimer from '../components/RoundTimer.svelte';
  import { INSTRUMENTS } from '../../../shared/instruments';
  import { PACK_CHORDS } from '../../../shared/chordShapes';
  import { CHORD_GOALS, roundLimit } from '../../../shared/types';

  const view = session.view;
  let cfg = $derived(chordSettings());
  let inRound = $derived(chords.phase === 'running');

  /** What a review would hold. */
  let review = $derived.by(() => {
    if (inRound || !chords.loaded) return '';
    const { due, fresh } = dueToday(cfg.pack);
    const parts = [...(due ? [ai(`${due} due`)] : []), ...(fresh ? [ai(`${fresh} new`)] : [])];
    return parts.join(' · ') || ai('None due');
  });

  /** What the session was played with. */
  const details = ({ config: c }: ChordsResult) => [rootDetail(c), ai(`${PACK_LABEL[c.pack].toLowerCase()} chords`)];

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
    {view}
    started={inRound}
    onStart={startOrResume}
    onTogglePause={() => session.togglePause()}
    onEnd={endSession}
    startLabel={chords.phase === 'done' && roundLimit(cfg).goal !== 'review' ? 'Again' : 'Start'}
    startDisabled={!inRound && !canStart()}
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
              names={PACK_CHORDS[chords.summary.config.pack].map((c) => c.type)}
              title={ai('chord')}
            />
          </RoundResults>
        {/key}
      {/if}
      {#if !inRound}
        <RoundPicker value={cfg} goals={CHORD_GOALS} onChange={(patch) => setChords(patch as Partial<typeof cfg>)} {review}>
          <RootBySwitch value={cfg.by} onChange={(by) => setChords({ by })} />
        </RoundPicker>
      {/if}
    {/snippet}
    {#snippet prompt()}
      <ChordLane tuning={INSTRUMENTS.guitar.tuning} queue={view.queue} picked={view.picked} shown={view.shown} byFret={cfg.by === 'fret'} />
    {/snippet}
    {#snippet status()}
      <RoundTimer
        limit={chords.limit}
        msLeft={chords.msLeft}
        msPlayed={chords.msPlayed}
        right={view.correct}
        wrong={view.wrong}
        share={chords.limit.goal === 'review' ? chords.done / Math.max(1, chords.done + chords.left) : undefined}
      />
    {/snippet}
  </DrillStage>

  {#if chords.loadError}
    <p class="error" role="alert">{chords.loadError}</p>
  {/if}

  {#if !inRound}
    <div class="pickers">
      <RootPicker value={cfg} onChange={setChords} />
      <PackPicker pack={cfg.pack} deck={chords.loaded ? packDeck(cfg.pack) : undefined} onChange={(pack) => setChords({ pack })} />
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
