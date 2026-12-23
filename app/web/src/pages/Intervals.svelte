<script lang="ts">
  import { ai } from '../../../shared/ai';
  import { onMount } from 'svelte';
  import { audio } from '../lib/audio/engine.svelte';
  import { account } from '../lib/account.svelte';
  import { instrument, intervalSettings } from '../lib/settings.svelte';
  import { drill, endSession, loadHistory, session, setIntervals, startOrResume, type IntervalsResult } from '../lib/intervals.svelte';
  import { INTERVAL_PRESET_LABEL, NOTE_PRESETS, intervalPreset, sameSet } from '../lib/noteChoices';
  import DrillStage from '../components/DrillStage.svelte';
  import RoundPicker from '../components/RoundPicker.svelte';
  import RoundTimer from '../components/RoundTimer.svelte';
  import RoundResults from '../components/RoundResults.svelte';
  import IntervalBoard from '../components/IntervalBoard.svelte';
  import IntervalTab from '../components/IntervalTab.svelte';
  import IntervalBreakdown from '../components/IntervalBreakdown.svelte';
  import NotesPicker from '../components/NotesPicker.svelte';
  import IntervalsPicker from '../components/IntervalsPicker.svelte';
  import FretRangePicker from '../components/FretRangePicker.svelte';
  import GuestNote from '../components/GuestNote.svelte';
  import { INSTRUMENTS } from '../../../shared/instruments';
  import { ROOT_FRETS, fourthsFret } from '../../../shared/intervals';
  import { FRET_PICKS, INTERVAL_BY, INTERVAL_GOALS, askedFrets, askedRoots, fretRange, type FretPick, type IntervalBy } from '../../../shared/types';

  const BY_LABEL: Record<IntervalBy, string> = { fret: 'Fret', note: 'Note' };
  const PICK_LABEL: Record<FretPick, string> = { random: 'Random', fixed: 'Fixed' };

  const view = session.view;
  let cfg = $derived(intervalSettings());
  let inRound = $derived(drill.phase === 'running');
  let now = $derived(view.queue[0]);

  let startLabel = $derived(drill.phase === 'running' ? 'Resume' : drill.phase === 'done' ? 'Again' : 'Start');

  function noteDetail(roots: string[]): string {
    if (roots.length === 1) return ai(`note ${roots[0]}`);
    return ai(`${NOTE_PRESETS.find((p) => sameSet(roots, p.roots))?.label.toLowerCase() ?? roots.length} notes`);
  }

  function fretDetail(frets: number[]): string {
    if (frets.length === 1) return ai(`fret ${frets[0]}`);
    return frets.length === ROOT_FRETS.length ? ai('random frets') : ai(`random frets ${frets[0]}-${frets[frets.length - 1]}`);
  }

  /** What the round was played with. */
  function details({ config: c }: IntervalsResult): string[] {
    const preset = intervalPreset(c.intervals);
    return [
      c.by === 'note' ? noteDetail(askedRoots(c)) : fretDetail(askedFrets(c)),
      ai(`${preset ? INTERVAL_PRESET_LABEL[preset].toLowerCase() : c.intervals.length} intervals`),
    ];
  }

  onMount(() => {
    session.attach();
    return () => session.detach();
  });

  $effect(() => {
    if (audio.status !== 'running') session.suspend();
  });

  $effect(() => {
    void account.user;
    if (!account.checking) void loadHistory();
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
            outsideWord={ai('in wrong octave')}
            countsTitle={ai('right / wrong note / right note in wrong octave')}
          >
            <IntervalBreakdown history={drill.summary.history} />
          </RoundResults>
        {/key}
      {/if}
      {#if !inRound}
        <RoundPicker value={cfg} goals={INTERVAL_GOALS} onChange={setIntervals}>
          <span class="seg" role="group" aria-label={ai('Show root as')}>
            {#each INTERVAL_BY as by}
              <button class:sel={cfg.by === by} aria-pressed={cfg.by === by} onclick={() => setIntervals({ by })}>{BY_LABEL[by]}</button>
            {/each}
          </span>
        </RoundPicker>
      {/if}
    {/snippet}
    {#snippet prompt()}
      {#if drill.limit.goal !== 'learn'}
        <IntervalTab
          tuning={INSTRUMENTS[instrument()].tuning}
          queue={view.queue}
          label={({ at, root }) => (cfg.by === 'fret' ? String(at.from.fret) : root)}
          leadPlayed={view.leadPlayed}
          missed={view.missed}
        />
      {:else if now?.at}
        <!-- Learn is about the shapes, so it shows them on the neck. -->
        <div class="prompt">
          <IntervalBoard
            tuning={INSTRUMENTS[instrument()].tuning}
            root={now.at.from}
            label={cfg.by === 'fret' ? String(now.at.from.fret) : now.root}
            answer={now.at.answer}
            fourths={fourthsFret(now.at)}
            due={!view.leadPlayed}
            reveal
          />
          <span class="interval" aria-live="polite">{now.tones[0]}</span>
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
      <section class="panel" aria-label={BY_LABEL[cfg.by]}>
        {#if cfg.by === 'fret'}
          <div class="picker-head">
            <h2>{BY_LABEL.fret}</h2>
            <span class="seg small" role="group" aria-label={ai('Root fret')}>
              {#each FRET_PICKS as p}
                <button class:sel={cfg.fretPick === p} aria-pressed={cfg.fretPick === p} onclick={() => setIntervals({ fretPick: p })}>{PICK_LABEL[p]}</button>
              {/each}
            </span>
          </div>
          {#if cfg.fretPick === 'fixed'}
            <div class="picks frets num" role="group" aria-label={BY_LABEL.fret}>
              {#each ROOT_FRETS as f}
                <button class:on={cfg.fret === f} aria-pressed={cfg.fret === f} onclick={() => setIntervals({ fret: f })}>{f}</button>
              {/each}
            </div>
          {:else}
            <FretRangePicker title={BY_LABEL.fret} range={fretRange(cfg)} onChange={(r) => setIntervals({ fretRange: r })} />
          {/if}
        {:else}
          <NotesPicker
            title={BY_LABEL.note}
            pick={cfg.notePick ?? 'multiple'}
            notes={askedRoots(cfg)}
            onPick={(notePick) => setIntervals({ notePick })}
            onChange={(notes) => setIntervals(cfg.notePick === 'one' ? { root: notes[0] } : { roots: notes })}
          />
        {/if}
      </section>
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
