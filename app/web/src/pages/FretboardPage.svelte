<script lang="ts">
  import { ai } from '../../../shared/ai';
  import { onMount, untrack } from 'svelte';
  import { audio } from '../lib/audio/engine.svelte';
  import { account } from '../lib/account.svelte';
  import { drillSettings, instrument } from '../lib/settings.svelte';
  import { INSTRUMENTS } from '../../../shared/instruments';
  import {
    board,
    boardView,
    canStart,
    endSession,
    fret,
    loadHistory,
    noteGoal,
    refreshStats,
    resetGuestFretboard,
    roundMs,
    setBoxShape,
    setFretboard,
    startOrResume,
  } from '../lib/fretboard.svelte';
  import DrillStage from '../components/DrillStage.svelte';
  import Fretboard from '../components/Fretboard.svelte';
  import RoundResults from '../components/RoundResults.svelte';
  import { BOX_SHAPES, FRET_COUNTS, boxSize, SPELLINGS, type BoxShape, type Spelling } from '../../../shared/fretboard';
  import {
    COLOR_BY,
    NOTE_COUNTS,
    ROUND_GOALS,
    ROUND_LENGTHS,
    STATS_DATA,
    boxShape,
    fretCount,
    roundLimit,
    type ColorBy,
    type RoundGoal,
  } from '../../../shared/types';

  const SPELLING_LABEL: Record<Spelling, string> = { natural: '♮', flat: '♭', sharp: '♯', all: 'All' };
  /** Tooltip and screen-reader name; "All" goes by its own label. */
  const SPELLING_TITLE: Partial<Record<Spelling, string>> = {
    natural: 'Naturals only',
    flat: 'Accidentals as flats',
    sharp: 'Accidentals as sharps',
  };
  const SHAPE_LABEL: Record<BoxShape, string> = { '12x1': '12x1', '4x3': '4x3', custom: 'Custom' };
  const COLOR_LABEL: Record<ColorBy, string> = { speed: 'Speed', accuracy: 'Accuracy' };
  const GOAL_LABEL: Record<RoundGoal, string> = { time: ai('Time'), notes: ai('Notes'), endless: 'Endless' };

  let cfg = $derived(drillSettings().fretboard);
  let inst = $derived(instrument());
  let inRound = $derived(fret.phase === 'running');
  let frets = $derived(fretCount(cfg, inst));
  let shape = $derived(boxShape(cfg));
  let data = $derived(cfg.data ?? 'size');
  // The squares show the answers the Data option picks, for the box's current size.
  let size = $derived(boxSize(cfg.box));
  $effect(() => {
    void data;
    void size;
    untrack(refreshStats);
  });
  let startable = $derived(canStart(cfg));
  /** How the next round will end. */
  let next = $derived(roundLimit(cfg));
  /** The running (or last) round's time limit; null for notes or endless. */
  let limitMs = $derived(roundMs(fret.limit));
  /** The running (or last) round's right notes to play; null for time or endless. */
  let goal = $derived(noteGoal(fret.limit));
  /** The guest reset asks "are you sure?" in place before it erases anything. */
  let confirmingReset = $state(false);
  let hasData = $derived(Object.keys(fret.cells).length > 0 || fret.summary != null);
  $effect(() => {
    if (inRound || !hasData) confirmingReset = false;
  });

  /** m:ss; a countdown rounds up, time played rounds down. */
  const clock = (ms: number, up = true) => {
    const s = up ? Math.ceil(ms / 1000) : Math.floor(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };

  let startLabel = $derived(fret.phase === 'running' ? 'Resume' : fret.phase === 'done' ? 'Again' : 'Start');
  onMount(() => {
    board.attach();
    return () => board.detach();
  });

  $effect(() => {
    if (audio.status !== 'running') board.suspend();
  });

  $effect(() => {
    void account.user;
    if (!account.checking) void loadHistory();
  });
</script>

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
  >
    {#snippet intro()}
      {#if fret.phase === 'done' && fret.summary}
        {#key fret.summary}<RoundResults result={fret.summary} />{/key}
      {:else if !startable}
        <p class="intro warn" role="status">Box contains no notes that match your settings.</p>
      {/if}
      {#if fret.phase !== 'running'}
        <div class="top">
          <span class="left">
          <span class="seg" role="group" aria-label={ai('Box shape')}>
            {#each BOX_SHAPES as sh}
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
          </span>
          <span class="seg mid" role="group" aria-label={ai('Session ends by')}>
            {#each ROUND_GOALS as g}
              <button class:sel={next.goal === g} aria-pressed={next.goal === g} onclick={() => setFretboard({ goal: g })}
                >{GOAL_LABEL[g]}</button
              >
            {/each}
          </span>
          {#if next.goal === 'time'}
            <span class="seg right" role="group" aria-label="Session length in minutes">
              {#each ROUND_LENGTHS as l}
                <button class:sel={next.length === l} aria-pressed={next.length === l} onclick={() => setFretboard({ length: l })}
                  >{l}</button
                >
              {/each}
            </span>
          {:else if next.goal === 'notes'}
            <span class="seg right" role="group" aria-label={ai('Session length in notes')}>
              {#each NOTE_COUNTS as n}
                <button class:sel={next.length === n} aria-pressed={next.length === n} onclick={() => setFretboard({ notes: n })}
                  >{n}</button
                >
              {/each}
            </span>
          {/if}
        </div>
      {/if}
    {/snippet}
    {#snippet status()}
      <div
        class="timer"
        role="timer"
        aria-label={limitMs == null ? 'Time played in the session' : 'Time left in the round'}
      >
        {#if limitMs == null}
          <span class="clock num">{clock(fret.msPlayed, false)}</span>
          {#if goal != null}
            <span class="track"><span class="fill" style:width={`${(100 * Math.min(fret.right, goal)) / goal}%`}></span></span>
          {/if}
        {:else}
          <span class="clock num">{clock(fret.msLeft)}</span>
          <span class="track"><span class="fill" style:width={`${(100 * fret.msLeft) / limitMs}%`}></span></span>
        {/if}
        <span class="count num"
          ><span class="ok">{boardView.correct} ✓</span> <span class="no">{boardView.wrong} ✗</span></span
        >
      </div>
    {/snippet}
  </DrillStage>

  <section class="panel board-panel" aria-label={ai('Fretboard')}>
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
        <div class="group" role="group" aria-label="Data">
          <span class="lbl">Data</span>
          <span class="seg small">
            {#each STATS_DATA as d}
              <button class:sel={data === d} aria-pressed={data === d} onclick={() => setFretboard({ data: d })}>{d === 'size' ? size : 'All'}</button>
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
    {#if fret.loadError}
      <p class="error" role="alert">Couldn't load your fretboard history: {fret.loadError}</p>
    {/if}
  </section>

  {#if !account.user && !account.checking}
    <div class="guest-row">
      <p class="guest-note muted"><a href="#/login">Sign in</a> to save stats</p>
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
  /* The goal bar stays centered above Start; the bars beside it come and go without moving it. */
  .top {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    column-gap: 1.6rem;
  }
  .top .left {
    grid-column: 1;
    justify-self: end;
    display: flex;
    gap: 1.6rem;
  }
  .top .mid {
    grid-column: 2;
  }
  .top .right {
    grid-column: 3;
    justify-self: start;
  }
  /* A bar of options, the chosen one in the main color. */
  .seg {
    display: inline-flex;
    background: var(--sub-alt-color);
    border-radius: var(--roundness);
    padding: 0 0.6rem;
  }
  .seg button {
    background: transparent;
    color: var(--sub-color);
    font-size: 0.9rem;
    padding: 0.75em 0.7em;
  }
  .seg button:hover {
    background: transparent;
    color: var(--text-color);
  }
  .seg button.sel {
    background: transparent;
    color: var(--main-color);
  }
  .seg.small {
    padding: 0 0.3rem;
  }
  .seg.small button {
    font-size: 0.8rem;
    padding: 0.35em 0.6em;
  }
  .intro {
    max-width: 34rem;
    margin: 0;
    color: var(--ink-2);
  }
  .intro.warn {
    color: var(--bad-ink);
  }
  .timer {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    flex: 1;
    max-width: 26rem;
  }
  .clock {
    color: var(--main-color);
    font-size: 2rem;
    font-weight: 400;
    min-width: 4.2rem;
    text-align: right;
  }
  .track {
    flex: 1;
    height: 6px;
    border-radius: 3px;
    background: var(--surface-3);
    overflow: hidden;
  }
  .fill {
    display: block;
    height: 100%;
    background: var(--accent);
    transition: width 0.1s linear;
  }
  .count {
    font-size: 0.95rem;
    white-space: nowrap;
  }
  .count .ok {
    color: var(--good-ink);
  }
  .count .no {
    color: var(--bad-ink);
  }
  .guest-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem 1rem;
    flex-wrap: wrap;
  }
  .guest-note {
    font-size: 0.85rem;
    margin: 0;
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
