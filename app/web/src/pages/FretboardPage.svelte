<script lang="ts">
  import { onMount } from 'svelte';
  import { audio } from '../lib/audio/engine.svelte';
  import { account } from '../lib/account.svelte';
  import { synced } from '../lib/settings.svelte';
  import { ROUND_MS, board, boardView, fret, loadHistory, setFretboard, startOrResume } from '../lib/fretboard.svelte';
  import DrillStage from '../components/DrillStage.svelte';
  import Fretboard from '../components/Fretboard.svelte';
  import { PER_NOTE, SPELLINGS, boxPitchClasses, spellings, type Spelling } from '../../../shared/fretboard';
  import { COLOR_BY, type ColorBy } from '../../../shared/types';

  const SPELLING_LABEL: Record<Spelling, string> = { both: '♯ and ♭', sharp: '♯', flat: '♭' };
  const COLOR_LABEL: Record<ColorBy, string> = { speed: 'Speed', accuracy: 'Accuracy' };

  let cfg = $derived(synced.settings.fretboard);
  let inRound = $derived(fret.phase === 'running');
  let notes = $derived(boxPitchClasses(cfg.box).length);
  const span = (lo: number, hi: number) => (lo === hi ? `${lo}` : `${lo}–${hi}`);

  const secs = (ms: number | null) => (ms == null ? '–' : (ms / 1000).toFixed(2));
  const pct = (r: number | null) => (r == null ? '–' : `${Math.round(r * 100)}%`);
  const clock = (ms: number) => {
    const s = Math.ceil(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
  const noteName = (pc: number) => spellings(pc, cfg.spelling).join('/');

  let startLabel = $derived(fret.phase === 'running' ? 'Resume round' : fret.phase === 'done' ? 'Go again' : 'Start round');
  let hint = $derived(
    fret.phase === 'done'
      ? 'or press Space. The next round asks more of your slow and missed notes.'
      : 'or press Space. One minute: play each note shown, inside the box.',
  );

  // Change since the previous round, as words (never color alone).
  let delta = $derived.by(() => {
    const s = fret.summary;
    const p = fret.previous;
    if (!s || !p) return null;
    const parts: { text: string; good: boolean | null }[] = [];
    const dn = s.answered - p.answered;
    parts.push({ text: dn === 0 ? 'same number answered' : `${dn > 0 ? '+' : '−'}${Math.abs(dn)} answered`, good: dn === 0 ? null : dn > 0 });
    if (s.medianMs != null && p.medianMs != null) {
      const d = s.medianMs - p.medianMs;
      parts.push({
        text: Math.abs(d) < 5 ? 'same median time' : `median ${(Math.abs(d) / 1000).toFixed(2)} s ${d < 0 ? 'faster' : 'slower'}`,
        good: Math.abs(d) < 5 ? null : d < 0,
      });
    }
    return parts;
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
        <div class="group" role="group" aria-label="Color the squares by">
          <span class="lbl">Color</span>
          {#each COLOR_BY as c}
            <button class="chip" class:sel={cfg.colorBy === c} aria-pressed={cfg.colorBy === c} onclick={() => setFretboard({ colorBy: c })}
              >{COLOR_LABEL[c]}</button
            >
          {/each}
        </div>
        <div class="group" role="group" aria-label="Name black keys as">
          <span class="lbl">Names</span>
          {#each SPELLINGS as sp}
            <button
              class="chip"
              class:sel={cfg.spelling === sp}
              aria-pressed={cfg.spelling === sp}
              disabled={inRound}
              onclick={() => setFretboard({ spelling: sp })}>{SPELLING_LABEL[sp]}</button
            >
          {/each}
        </div>
        <label class="check" title={inRound ? 'Hidden during a round' : ''}>
          <input type="checkbox" checked={cfg.showNames} onchange={(e) => setFretboard({ showNames: e.currentTarget.checked })} />
          Show note names
        </label>
      </div>
    </div>

    <Fretboard
      box={cfg.box}
      onBoxChange={(box) => setFretboard({ box })}
      locked={inRound}
      cells={fret.cells}
      colorBy={cfg.colorBy}
      showNames={cfg.showNames}
      spelling={cfg.spelling}
      flash={fret.flash}
    />
    {#if fret.loadError}
      <p class="error" role="alert">Couldn't load your fretboard history: {fret.loadError}</p>
    {/if}
  </section>

  <DrillStage view={boardView} started={inRound} onStart={startOrResume} onTogglePause={() => board.togglePause()} {startLabel} {hint} compact>
    {#snippet intro()}
      {#if fret.phase === 'done' && fret.summary}
        {@const s = fret.summary}
        <div class="results" aria-live="polite">
          <h3>Time's up</h3>
          <div class="tiles">
            <div class="tile"><span class="v num">{s.answered}</span><span class="k">Answered</span></div>
            <div class="tile"><span class="v num">{s.wrong}</span><span class="k">Wrong notes</span></div>
            <div class="tile"><span class="v num">{pct(s.accuracy)}</span><span class="k">Accuracy</span></div>
            <div class="tile"><span class="v num">{secs(s.medianMs)}</span><span class="k">Median s</span></div>
          </div>
          {#if s.slowest.length}
            <p class="line">
              <span class="muted">Slowest:</span>
              {#each s.slowest as n, i}{i ? ' · ' : ' '}<strong>{noteName(n.pc)}</strong> {secs(n.ms)} s{/each}
            </p>
          {/if}
          {#if delta}
            <p class="line">
              <span class="muted">Since last round:</span>
              {#each delta as d, i}{i ? ' · ' : ' '}<span class:good={d.good === true} class:bad={d.good === false}>{d.text}</span>{/each}
            </p>
          {/if}
        </div>
      {:else if fret.phase === 'idle'}
        <p class="intro">
          Play the note shown on a string inside the box. Each of its {notes} notes comes up {PER_NOTE} times per bag, in random
          order. You have one minute.
        </p>
      {/if}
    {/snippet}
    {#snippet status()}
      <div class="timer" role="timer" aria-label="Time left in the round">
        <span class="clock num">{clock(fret.msLeft)}</span>
        <span class="track"><span class="fill" style:width={`${(100 * fret.msLeft) / ROUND_MS}%`}></span></span>
        <span class="count num"
          ><span class="ok">{boardView.correct} ✓</span> <span class="no">{boardView.wrong} ✗</span></span
        >
      </div>
    {/snippet}
  </DrillStage>

  {#if !account.user && !account.checking}
    <p class="guest-note muted">Guest: stats last until you close this tab. <a href="#/login">Sign in</a> to keep them.</p>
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
  .guest-note {
    font-size: 0.85rem;
    margin: 0;
  }
</style>
