<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { drillsHear } from '../lib/audio/engine.svelte';
  import { account } from '../lib/account.svelte';
  import { drillSettings, instrument, synced } from '../lib/settings.svelte';
  import { INSTRUMENTS, stringNames } from '../../../shared/instruments';
  import {
    board,
    boardView,
    canStart,
    endSession,
    fret,
    loadHistory,
    refreshStats,
    resetGuestFretboard,
    setBoxShape,
    setFretboard,
    startOrResume,
    type RoundResult,
  } from '../lib/fretboard.svelte';
  import DrillStage from '../components/DrillStage.svelte';
  import Fretboard from '../components/Fretboard.svelte';
  import NoteBreakdown from '../components/NoteBreakdown.svelte';
  import NoteTab from '../components/NoteTab.svelte';
  import { COLOR_LABEL, OCTAVE_LABEL, SHAPE_LABEL } from '../lib/labels';
  import RoundResults from '../components/RoundResults.svelte';
  import RoundPicker from '../components/RoundPicker.svelte';
  import RoundTimer from '../components/RoundTimer.svelte';
  import GuestNote from '../components/GuestNote.svelte';
  import { BOX_SHAPES, FRET_COUNTS, boxSize, isAllBox, SPELLINGS, type BoxShape, type Spelling } from '../../../shared/fretboard';
  import {
    COLOR_BY,
    boxShape,
    fretCount,
  } from '../../../shared/types';

  const SPELLING_LABEL: Record<Spelling, string> = { natural: '♮', flat: '♭', sharp: '♯', all: 'All' };
  /** Tooltip and screen-reader name; "All" goes by its own label. */
  const SPELLING_TITLE: Partial<Record<Spelling, string>> = {
    natural: 'Naturals only',
    flat: 'Accidentals as flats',
    sharp: 'Accidentals as sharps',
  };

  let cfg = $derived(drillSettings().fretboard);
  let inst = $derived(instrument());
  let inRound = $derived(fret.phase === 'running');
  let frets = $derived(fretCount(cfg, inst));
  let shape = $derived(boxShape(cfg));
  let shapes = $derived(BOX_SHAPES.filter((sh) => sh !== 'custom' || synced.settings.customBoxes));
  // The squares show the answers for the box's current size.
  let size = $derived(boxSize(cfg.box));
  $effect(() => {
    void size;
    untrack(refreshStats);
  });
  let startable = $derived(canStart(cfg));
  /** The guest reset asks "are you sure?" in place before it erases anything. */
  let confirmingReset = $state(false);
  let hasData = $derived(Object.keys(fret.cells).length > 0 || fret.summary != null);
  $effect(() => {
    if (inRound || !hasData) confirmingReset = false;
  });

  const SPELLING_WORDS: Record<Spelling, string> = {
    natural: 'naturals',
    sharp: 'all notes, ♯',
    flat: 'all notes, ♭',
    all: 'all notes, ♯ and ♭',
  };
  const span = (lo: number, hi: number) => (lo === hi ? `${lo}` : `${lo}–${hi}`);
  /** What the round was played with: the notes, and the box's frets and strings low to high (e.g. "EADGBe"). */
  function details({ box, spelling, instrument }: RoundResult): string[] {
    const names = stringNames(INSTRUMENTS[instrument].tuning);
    const strings = names.slice(box.loString - 1, box.hiString).reverse().join('');
    return [SPELLING_WORDS[spelling], `frets ${span(box.loFret, box.hiFret)} · strings ${strings}`];
  }

  let startLabel = $derived(fret.phase === 'done' ? 'Again' : 'Start');
  onMount(() => {
    board.attach();
    return () => board.detach();
  });

  $effect(() => {
    if (!drillsHear()) board.suspend();
  });

  $effect(() => {
    void account.user;
    if (!account.checking && !account.offline) void loadHistory();
  });
</script>

{#snippet allPrompt()}
  <NoteTab tuning={INSTRUMENTS[inst].tuning} queue={boardView.queue} missed={boardView.missed} />
{/snippet}

<div class="page">
  <DrillStage
    view={boardView}
    started={inRound}
    onStart={startOrResume}
    onTogglePause={() => board.togglePause()}
    onEnd={endSession}
    {startLabel}
    startDisabled={fret.phase !== 'running' && !startable}
    wide={fret.phase === 'done' && fret.summary != null}
    prompt={shape === 'all' ? allPrompt : undefined}
  >
    {#snippet intro()}
      {#if fret.phase === 'done' && fret.summary}
        {#key fret.summary}
          {@const all = isAllBox(fret.summary.box, INSTRUMENTS[fret.summary.instrument].tuning)}
          <RoundResults
            result={fret.summary}
            details={details(fret.summary)}
            outsideWord={all ? OCTAVE_LABEL.count : 'outside the box'}
            countsTitle={all ? OCTAVE_LABEL.counts : 'right / wrong note / right note outside the box'}
          >
            <NoteBreakdown
              history={fret.summary.history}
              averages={fret.summary.averages}
              box={fret.summary.box}
              tuning={INSTRUMENTS[fret.summary.instrument].tuning}
            />
          </RoundResults>
        {/key}
      {:else if !startable}
        <p class="intro warn" role="status">Box contains no notes that match your settings.</p>
      {/if}
      {#if fret.phase !== 'running'}
        <RoundPicker value={cfg} onChange={setFretboard}>
          <span class="seg" role="group" aria-label="Box shape">
            {#each shapes as sh}
              <button class:sel={shape === sh} aria-pressed={shape === sh} onclick={() => setBoxShape(sh)}>{SHAPE_LABEL[sh]}</button>
            {/each}
          </span>
          <span class="seg" role="group" aria-label="Notes to drill">
            {#each SPELLINGS as sp}
              <button
                class:sel={cfg.spelling === sp}
                aria-pressed={cfg.spelling === sp}
                title={SPELLING_TITLE[sp]}
                aria-label={SPELLING_TITLE[sp]}
                onclick={() => setFretboard({ spelling: sp })}>{SPELLING_LABEL[sp]}</button
              >
            {/each}
          </span>
        </RoundPicker>
      {/if}
    {/snippet}
    {#snippet status()}
      <RoundTimer limit={fret.limit} msLeft={fret.msLeft} msPlayed={fret.msPlayed} right={boardView.correct} wrong={boardView.wrong} />
    {/snippet}
  </DrillStage>

  <section class="panel board-panel" aria-label="Fretboard">
    <div class="head">
      <div class="controls">
        <label class="group" title={inRound ? 'Fretboard box is locked until session is ended' : ''}>
          <span class="lbl">Frets</span>
          <select
            class="frets"
            value={frets}
            disabled={inRound}
            onchange={(e) => setFretboard({ frets: Number(e.currentTarget.value) })}
          >
            {#each FRET_COUNTS as n}<option value={n}>{n}</option>{/each}
          </select>
        </label>
        <div class="group" role="group" aria-label="Color the squares by">
          <span class="lbl">Color</span>
          <span class="seg small">
            {#each COLOR_BY as c}
              <button class:sel={cfg.colorBy === c} aria-pressed={cfg.colorBy === c} onclick={() => setFretboard({ colorBy: c })}
                >{COLOR_LABEL[c]}</button
              >
            {/each}
          </span>
        </div>
        <label class="check">
          <input
            type="checkbox"
            role="switch"
            class="switch"
            checked={cfg.showNames}
            onchange={(e) => setFretboard({ showNames: e.currentTarget.checked })}
          />
          Note Names
        </label>
        <label class="check">
          <input
            type="checkbox"
            role="switch"
            class="switch"
            checked={cfg.splitSpellings ?? false}
            onchange={(e) => setFretboard({ splitSpellings: e.currentTarget.checked })}
          />
          Split ♯ / ♭
        </label>
      </div>
    </div>

    <Fretboard
      tuning={INSTRUMENTS[inst].tuning}
      box={cfg.box}
      onBoxChange={(box) => setFretboard({ box })}
      resizable={shape === 'custom'}
      locked={inRound}
      cells={fret.cells}
      spelled={fret.spelled}
      split={cfg.splitSpellings ?? false}
      colorBy={cfg.colorBy}
      showNames={cfg.showNames}
      spelling={cfg.spelling}
      flash={fret.flash}
      {frets}
    />
    {#if fret.loadError && !account.offline}
      <p class="error" role="alert">{fret.loadError}</p>
    {/if}
  </section>

  {#if !account.user && !account.checking}
    <div class="guest-row">
      <GuestNote />
      {#if !inRound && hasData}
        {#if confirmingReset}
          <span class="reset-confirm" role="group" aria-label="Confirm reset">
            <span>Delete all fretboard stats?</span>
            <button class="ghost small danger" onclick={() => { resetGuestFretboard(); confirmingReset = false; }}>Delete</button>
            <button class="ghost small" onclick={() => (confirmingReset = false)}>Cancel</button>
          </span>
        {:else}
          <button class="ghost small" onclick={() => (confirmingReset = true)}>Reset fretboard stats</button>
        {/if}
      {/if}
    </div>
  {/if}
</div>

<style>
  .page {
    display: flex;
    flex-direction: column;
    gap: 2rem;
  }
  .board-panel {
    margin-top: 1rem;
  }
  .head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 1rem;
    flex-wrap: wrap;
    margin-bottom: 0.6rem;
  }
  .controls {
    display: flex;
    align-items: center;
    gap: 1.2rem;
    flex-wrap: wrap;
  }
  .group {
    display: flex;
    align-items: center;
    gap: 0.3rem;
  }
  .frets {
    padding: 0.25rem 0.4rem;
    font-size: 0.85rem;
  }
  .lbl {
    font-size: 0.8rem;
    color: var(--ink-2);
    margin-right: 0.2rem;
  }
  .check {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.85rem;
    color: var(--ink-2);
    cursor: pointer;
  }
  /* An on/off switch drawn over a checkbox. */
  .switch {
    appearance: none;
    position: relative;
    flex: none;
    width: 2rem;
    height: 1.1rem;
    margin: 0;
    padding: 0;
    border-radius: 999px;
    background: var(--sub-alt-color);
    cursor: pointer;
    transition: background 0.125s;
  }
  .switch::before {
    content: '';
    position: absolute;
    top: 0.15rem;
    left: 0.15rem;
    width: 0.8rem;
    height: 0.8rem;
    border-radius: 50%;
    background: var(--sub-color);
    transition:
      transform 0.125s,
      background 0.125s;
  }
  .switch:checked {
    background: var(--main-color);
  }
  .switch:checked::before {
    transform: translateX(0.9rem);
    background: var(--bg-color);
  }
  .intro {
    max-width: 34rem;
    margin: 0;
    color: var(--ink-2);
  }
  .intro.warn {
    color: var(--bad-ink);
  }
  .guest-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem 1rem;
    flex-wrap: wrap;
  }
  .reset-confirm {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.85rem;
  }
  button.small {
    font-size: 0.85rem;
    padding: 0.3rem 0.7rem;
  }
</style>
