<script lang="ts">
  import { onMount } from 'svelte';
  import { audio } from '../lib/audio/engine.svelte';
  import { account } from '../lib/account.svelte';
  import { synced } from '../lib/settings.svelte';
  import {
    board,
    boardView,
    canStart,
    endSession,
    fret,
    loadHistory,
    resetGuestFretboard,
    roundMs,
    setFretboard,
    startOrResume,
  } from '../lib/fretboard.svelte';
  import DrillStage from '../components/DrillStage.svelte';
  import Fretboard from '../components/Fretboard.svelte';
  import { FRET_COUNTS, PER_NOTE, SPELLINGS, drillPitchClasses, type Spelling } from '../../../shared/fretboard';
  import { COLOR_BY, ROUND_LENGTHS, fretCount, roundLength, type ColorBy, type RoundLength } from '../../../shared/types';

  const SPELLING_LABEL: Record<Spelling, string> = { natural: '♮', flat: '♭', sharp: '♯', all: 'All' };
  const SPELLING_TITLE: Record<Spelling, string> = {
    natural: 'Naturals only',
    flat: 'Every note, black keys as flats',
    sharp: 'Every note, black keys as sharps',
    all: 'Every note, black keys as sharps and as flats',
  };
  const COLOR_LABEL: Record<ColorBy, string> = { speed: 'Speed', accuracy: 'Accuracy' };
  const LENGTH_LABEL: Record<RoundLength, string> = { 1: '1 min', 3: '3 min', 5: '5 min', endless: 'Endless' };
  const LENGTH_WORDS: Record<RoundLength, string> = { 1: 'one minute', 3: 'three minutes', 5: 'five minutes', endless: '' };

  let cfg = $derived(synced.settings.fretboard);
  let inRound = $derived(fret.phase === 'running');
  let frets = $derived(fretCount(cfg));
  /** Notes in the box that the chosen note set asks. */
  let notes = $derived(drillPitchClasses(cfg.box, cfg.spelling).length);
  let startable = $derived(canStart(cfg));
  /** The length the next round will have. */
  let length = $derived(roundLength(cfg));
  /** The running (or last) round's time limit; null when endless. */
  let limitMs = $derived(roundMs(fret.length));
  /** The guest reset asks "are you sure?" in place before it erases anything. */
  let confirmingReset = $state(false);
  let hasData = $derived(Object.keys(fret.cells).length > 0 || fret.summary != null);
  $effect(() => {
    if (inRound || !hasData) confirmingReset = false;
  });
  const span = (lo: number, hi: number) => (lo === hi ? `${lo}` : `${lo}–${hi}`);

  const secs = (ms: number | null) => (ms == null ? '–' : (ms / 1000).toFixed(2));
  const pct = (r: number | null) => (r == null ? '–' : `${Math.round(r * 100)}%`);
  /** m:ss; a countdown rounds up, time played rounds down. */
  const clock = (ms: number, up = true) => {
    const s = up ? Math.ceil(ms / 1000) : Math.floor(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };

  let startLabel = $derived(fret.phase === 'running' ? 'Resume round' : fret.phase === 'done' ? 'Go again' : 'Start round');
  let hint = $derived(
    length === 'endless'
      ? 'or press Space. Endless: your slow and missed notes come up more often, until you pause and end it.'
      : `or press Space. ${LENGTH_WORDS[length][0].toUpperCase()}${LENGTH_WORDS[length].slice(1)}: your slow and missed notes come up more often.`,
  );
  let resultTitle = $derived(
    !fret.summary ? '' : fret.summary.length === 'endless' ? 'Session ended' : fret.summary.early ? 'Round ended early' : "Time's up",
  );

  // Change since the previous round, as words (never color alone).
  let delta = $derived.by(() => {
    const s = fret.summary;
    const p = fret.previous;
    if (!s || !p) return null;
    const parts: { text: string; good: boolean | null }[] = [];
    // Counts only compare between full rounds of the same length.
    if (!s.early && !p.early && s.length === p.length) {
      const dn = s.answered - p.answered;
      parts.push({ text: dn === 0 ? 'same number answered' : `${dn > 0 ? '+' : '−'}${Math.abs(dn)} answered`, good: dn === 0 ? null : dn > 0 });
    }
    if (s.medianMs != null && p.medianMs != null) {
      const d = s.medianMs - p.medianMs;
      parts.push({
        text: Math.abs(d) < 5 ? 'same median time' : `median ${(Math.abs(d) / 1000).toFixed(2)} s ${d < 0 ? 'faster' : 'slower'}`,
        good: Math.abs(d) < 5 ? null : d < 0,
      });
    }
    return parts.length ? parts : null;
  });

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
    {hint}
    startDisabled={fret.phase !== 'running' && !startable}
  >
    {#snippet intro()}
      {#if fret.phase === 'done' && fret.summary}
        {@const s = fret.summary}
        <div class="results" aria-live="polite">
          <h3>{resultTitle}</h3>
          {#if s.early}<p class="line muted">Played for {clock(s.activeMs, false)}</p>{/if}
          <div class="tiles">
            <div class="tile"><span class="v num">{s.answered}</span><span class="k">Answered</span></div>
            <div class="tile"><span class="v num">{s.wrong}</span><span class="k">Wrong notes</span></div>
            <div class="tile"><span class="v num">{pct(s.accuracy)}</span><span class="k">Accuracy</span></div>
            <div class="tile"><span class="v num">{secs(s.medianMs)}</span><span class="k">Median s</span></div>
          </div>
          {#if s.slowest.length}
            <p class="line">
              <span class="muted">Slowest:</span>
              {#each s.slowest as n, i}{i ? ' · ' : ' '}<strong>{n.name}</strong> {secs(n.ms)} s{/each}
            </p>
          {/if}
          {#if delta}
            <p class="line">
              <span class="muted">Since last round:</span>
              {#each delta as d, i}{i ? ' · ' : ' '}<span class:good={d.good === true} class:bad={d.good === false}>{d.text}</span>{/each}
            </p>
          {/if}
        </div>
      {:else if fret.phase === 'idle' && !startable}
        <p class="intro warn" role="status">
          The box holds no natural notes. Move or grow it, or pick another note set, to start.
        </p>
      {:else if fret.phase === 'idle'}
        <p class="intro">
          Play the note shown on a string inside the box, in random order, never the same note twice in a row. Each bag
          holds {PER_NOTE} of each of its {notes} notes on average, more of the ones the board shows as slow or missed.
          {length === 'endless' ? 'No timer: pause to end the session.' : `You have ${LENGTH_WORDS[length]}.`}
        </p>
      {:else if !startable}
        <p class="intro warn" role="status">
          The box holds no natural notes. Move or grow it, or pick another note set, to go again.
        </p>
      {/if}
      {#if fret.phase !== 'running'}
        <div class="group" role="group" aria-label="Round length">
          <span class="lbl">Length</span>
          {#each ROUND_LENGTHS as l}
            <button class="chip" class:sel={length === l} aria-pressed={length === l} onclick={() => setFretboard({ length: l })}
              >{LENGTH_LABEL[l]}</button
            >
          {/each}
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
          <span class="endless muted">Endless</span>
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

  <section class="panel board-panel" aria-label="Fretboard">
    <div class="head">
      <div class="title">
        <h2>Fretboard</h2>
        <span class="muted">
          Box: frets {span(cfg.box.loFret, cfg.box.hiFret)} · strings {span(cfg.box.loString, cfg.box.hiString)} · {notes}
          {notes === 1 ? 'note' : 'notes'}
          {#if inRound}<span class="lock">(locked during the round)</span>{/if}
        </span>
      </div>
      <div class="controls">
        <label class="group" title={inRound ? 'Locked during the round' : ''}>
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
          {#each COLOR_BY as c}
            <button class="chip" class:sel={cfg.colorBy === c} aria-pressed={cfg.colorBy === c} onclick={() => setFretboard({ colorBy: c })}
              >{COLOR_LABEL[c]}</button
            >
          {/each}
        </div>
        <div class="group" role="group" aria-label="Notes to drill">
          <span class="lbl">Notes</span>
          {#each SPELLINGS as sp}
            <button
              class="chip"
              class:sel={cfg.spelling === sp}
              aria-pressed={cfg.spelling === sp}
              title={SPELLING_TITLE[sp]}
              aria-label={SPELLING_TITLE[sp]}
              disabled={inRound}
              onclick={() => setFretboard({ spelling: sp })}>{SPELLING_LABEL[sp]}</button
            >
          {/each}
        </div>
        <label class="check" title={inRound ? 'Hidden during a round' : ''}>
          <input type="checkbox" checked={cfg.showNames} onchange={(e) => setFretboard({ showNames: e.currentTarget.checked })} />
          Show note names
        </label>
        <label class="check" title="Split each black-key square into a sharp half (left) and a flat half (right), each with its own stats">
          <input
            type="checkbox"
            checked={cfg.splitSpellings ?? false}
            onchange={(e) => setFretboard({ splitSpellings: e.currentTarget.checked })}
          />
          Split ♯ / ♭
        </label>
      </div>
    </div>

    <Fretboard
      box={cfg.box}
      onBoxChange={(box) => setFretboard({ box })}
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
      <p class="guest-note muted">Guest: stats last until you close this tab. <a href="#/login">Sign in</a> to keep them.</p>
      {#if !inRound && hasData}
        {#if confirmingReset}
          <span class="reset-confirm" role="group" aria-label="Confirm reset">
            <span>Erase all fretboard stats in this tab?</span>
            <button class="ghost small danger" onclick={() => { resetGuestFretboard(); confirmingReset = false; }}>Erase</button>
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
    gap: 1rem;
  }
  .board-panel {
    padding: 0.9rem 1rem 0.8rem;
  }
  .head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 1rem;
    flex-wrap: wrap;
    margin-bottom: 0.6rem;
  }
  .title {
    display: flex;
    align-items: baseline;
    gap: 0.8rem;
    flex-wrap: wrap;
  }
  .title .muted {
    font-size: 0.85rem;
  }
  .lock {
    color: var(--ink-3);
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
  .sel {
    background: rgba(51, 140, 237, 0.18);
    border-color: var(--accent);
  }
  .check {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    font-size: 0.85rem;
    color: var(--ink-2);
    cursor: pointer;
  }
  .intro {
    max-width: 34rem;
    margin: 0;
    color: var(--ink-2);
  }
  .intro.warn {
    color: var(--bad-ink);
  }
  .results {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.6rem;
  }
  .results h3 {
    font-size: 0.85rem;
  }
  .tiles {
    display: flex;
    gap: 0.75rem;
    flex-wrap: wrap;
    justify-content: center;
  }
  .tile {
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 0.6rem 1rem;
    display: flex;
    flex-direction: column;
    min-width: 7.5rem;
  }
  .tile .v {
    font-size: 1.6rem;
    font-weight: 700;
  }
  .tile .k {
    font-size: 0.8rem;
    color: var(--ink-2);
  }
  .line {
    margin: 0;
  }
  .good {
    color: var(--good-ink);
  }
  .bad {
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
    font-size: 1.8rem;
    font-weight: 700;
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
  .endless {
    flex: 1;
    font-size: 0.85rem;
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
  button.danger {
    color: var(--bad-ink);
    border-color: var(--bad);
  }
</style>
