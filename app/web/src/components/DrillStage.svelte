<script lang="ts">
  // The stage every drill page shares: start screen, paused screen, the queue of
  // notes to play (big current note, next ones smaller) and the detected-note bar.
  // Space starts, pauses and resumes. Playing a C arpeggio (C E G C, going up)
  // on the start screen also starts, so you need not reach for the keyboard.
  import type { Snippet } from 'svelte';
  import { audio, onDetector, startAudio } from '../lib/audio/engine.svelte';
  import { ArpeggioMatcher, arpeggio } from '../lib/arpeggio';
  import { local, synced } from '../lib/settings.svelte';
  import type { StageView } from '../lib/session.svelte';

  let {
    view,
    started,
    onStart,
    onTogglePause,
    onEnd,
    endLabel = 'End session',
    startLabel = 'Start practice',
    hint = 'or press Space. Pick the note shown, anywhere on the neck.',
    compact = false,
    intro,
    status,
  }: {
    view: StageView;
    /** The drill is under way (the queue shows once audio is running too). */
    started: boolean;
    /** Called once the audio input is running. */
    onStart: () => void;
    onTogglePause: () => void;
    /** Shown as a button above Resume on the pause screen (e.g. end the round early). */
    onEnd?: () => void;
    endLabel?: string;
    startLabel?: string;
    hint?: string;
    /** Shorter stage, for pages with more above it. */
    compact?: boolean;
    /** Shown above the start button (e.g. the last round's results). */
    intro?: Snippet;
    /** Shown in the bottom bar while the drill runs (e.g. a round timer). */
    status?: Snippet;
  } = $props();

  let live = $derived(started && audio.status === 'running');

  async function begin() {
    if (audio.status !== 'running') await startAudio();
    if (audio.status === 'running') onStart();
  }

  // Start-by-arpeggio: always C E G C.
  const arp = arpeggio('C');
  let arpStep = $state(0);
  let listening = $derived(!live && !!local.input && audio.status === 'running');

  $effect(() => {
    if (!listening) return;
    const matcher = new ArpeggioMatcher(arp);
    arpStep = 0;
    return onDetector((ev) => {
      if (ev.kind !== 'note') return;
      const done = matcher.onNote(ev.midi);
      arpStep = matcher.step;
      if (done) void begin();
    });
  });

  // Listen for the arpeggio without a click when that needs no prompt: the input
  // is chosen, the page has had a click or key (so audio may start), and for a
  // browser input the microphone is already allowed.
  $effect(() => {
    if (live || audio.status !== 'off' || audio.released || !local.input) return;
    if (!navigator.userActivation?.hasBeenActive) return;
    const sel = local.input;
    let cancelled = false;
    void (async () => {
      if (sel.kind === 'browser') {
        const perm = await navigator.permissions?.query({ name: 'microphone' as PermissionName }).catch(() => null);
        if (perm?.state !== 'granted') return;
      }
      if (!cancelled && audio.status === 'off') await startAudio();
    })();
    return () => {
      cancelled = true;
    };
  });

  function onKey(e: KeyboardEvent) {
    if (e.code !== 'Space' || e.repeat) return;
    const t = e.target as HTMLElement;
    if (t.closest('input, select, textarea, button')) return;
    e.preventDefault();
    if (!live) void begin();
    else onTogglePause();
  }
</script>

<svelte:window onkeydown={onKey} />

<div class="stage panel" class:compact>
  {#if !live}
    <div class="start">
      {#if !local.input}
        <p>Choose your guitar's input first.</p>
        <a class="button" href="#/settings">Open Settings</a>
      {:else}
        {@render intro?.()}
        <button class="primary big" onclick={begin} disabled={audio.status === 'starting'}>
          {audio.status === 'starting' ? 'Starting…' : startLabel}
        </button>
        <p class="muted">{hint}</p>
        {#if listening}
          <p class="arp" aria-live="polite">
            <span class="muted">Or play</span>
            <span class="arp-notes" aria-label={`${arp.notes.join(' ')}, ascending`}>
              {#each arp.notes as n, i}
                <span class:done={i < arpStep} class:now={i === arpStep}>{n}</span>
              {/each}
            </span>
            <span class="muted">going up, to start</span>
          </p>
        {/if}
        {#if audio.status === 'error'}<p class="error" role="alert">{audio.error}</p>{/if}
      {/if}
    </div>
  {:else if view.paused}
    <div class="paused">
      <span class="big-word">Paused</span>
      <span class="muted">
        {view.autoPaused ? `No notes for ${synced.settings.autoPauseSec} seconds. ` : ''}Pick any note or press Space to continue.
      </span>
      <div class="pause-actions">
        {#if onEnd}<button onclick={onEnd}>{endLabel}</button>{/if}
        <button class="primary" onclick={onTogglePause}>Resume <kbd>Space</kbd></button>
      </div>
    </div>
  {:else}
    <div class="queue" aria-live="polite">
      {#each view.queue as item, qi (qi + item.root)}
        <div class="item" class:current={qi === 0}>
          <div class="root">{item.root}</div>
          {#if item.tones.length > 1 || item.tones[0] !== '1'}
            <div class="tones">
              {#each item.tones as tone, ti}
                <span class:done={qi === 0 && ti < view.toneIdx} class:now={qi === 0 && ti === view.toneIdx}>{tone}</span>
              {/each}
            </div>
          {/if}
        </div>
      {/each}
    </div>
  {/if}

  {#if live}
    <div class="bottom">
      <div class="detected">
        {#if view.feedback}
          {#key view.feedback.seq}
            <span class="fb" class:ok={view.feedback.correct} class:bad={!view.feedback.correct}>
              <span class="mark" aria-hidden="true">{view.feedback.correct ? '✓' : '✗'}</span>
              {view.feedback.text}
              <span class="oct">{view.feedback.octave}{view.feedback.note ? ` · ${view.feedback.note}` : ''}</span>
              <span class="sr">{view.feedback.correct ? 'correct' : 'wrong'}</span>
            </span>
          {/key}
        {:else}
          <span class="muted">Detected notes appear here</span>
        {/if}
      </div>
      {@render status?.()}
      {#if !view.paused}<button onclick={onTogglePause}>Pause <kbd>Space</kbd></button>{/if}
    </div>
  {/if}
</div>

<style>
  .stage {
    min-height: 420px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 1.5rem;
  }
  .stage.compact {
    min-height: 320px;
    padding: 1.2rem 1.5rem;
  }
  .start {
    margin: auto;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.8rem;
  }
  .start p {
    margin: 0;
  }
  .arp {
    display: flex;
    align-items: baseline;
    gap: 0.7rem;
    flex-wrap: wrap;
    justify-content: center;
  }
  .arp-notes {
    display: inline-flex;
    gap: 0.6rem;
    font-size: 1.6rem;
    font-weight: 700;
  }
  .arp-notes .done {
    color: var(--good-ink);
  }
  .arp-notes .now {
    border-bottom: 3px solid var(--accent);
  }
  .button {
    display: inline-block;
    padding: 0.6rem 1.2rem;
    border-radius: 8px;
    text-decoration: none;
    background: var(--accent);
    color: #fff;
    font-weight: 600;
  }
  .big {
    font-size: 1.2rem;
    padding: 0.8rem 2rem;
  }
  .paused {
    margin: auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.6rem;
    background: none;
    border: none;
    padding: 3rem;
  }
  .compact .paused {
    padding: 1.5rem;
  }
  .pause-actions {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 0.5rem;
    margin-top: 0.4rem;
    min-width: 11rem;
  }
  .pause-actions .primary kbd {
    color: inherit;
    border-color: currentColor;
  }
  .big-word {
    font-size: clamp(2.5rem, 7vw, 4.5rem);
    font-weight: 700;
    color: var(--ink-2);
  }
  .queue {
    display: grid;
    grid-template-columns: 2.2fr 1fr 1fr 1fr;
    align-items: end;
    gap: 1rem;
    flex: 1;
  }
  .item {
    text-align: center;
    color: var(--ink-3);
  }
  .item .root {
    font-size: clamp(2.5rem, 6vw, 4.5rem);
    font-weight: 700;
    line-height: 1;
  }
  .item.current {
    color: var(--ink);
  }
  .item.current .root {
    font-size: clamp(6rem, 18vw, 12rem);
    letter-spacing: -0.04em;
  }
  .compact .item .root {
    font-size: clamp(2rem, 5vw, 3.5rem);
  }
  .compact .item.current .root {
    font-size: clamp(4.5rem, 12vw, 8.5rem);
  }
  .tones {
    display: flex;
    justify-content: center;
    gap: 0.6rem;
    margin-top: 0.6rem;
    font-size: 1.1rem;
    font-weight: 600;
  }
  .current .tones {
    font-size: clamp(1.4rem, 3vw, 2.2rem);
  }
  .tones .done {
    color: var(--ink-3);
    text-decoration: line-through;
  }
  .tones .now {
    color: var(--accent-ink);
    border-bottom: 3px solid var(--accent);
  }
  .bottom {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 1rem;
    margin-top: 1.5rem;
  }
  .compact .bottom {
    margin-top: 1rem;
  }
  .detected {
    font-size: 1.8rem;
    font-weight: 700;
    min-height: 2.6rem;
  }
  .fb {
    display: inline-flex;
    align-items: baseline;
    gap: 0.5rem;
    animation: flash 0.35s ease-out;
  }
  .fb.ok {
    color: var(--good-ink);
  }
  .fb.bad {
    color: var(--bad-ink);
  }
  .oct {
    font-size: 0.9rem;
    font-weight: 500;
    color: var(--ink-2);
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  @keyframes flash {
    from {
      transform: scale(1.15);
    }
    to {
      transform: scale(1);
    }
  }
  kbd {
    font-family: var(--mono);
    font-size: 0.75rem;
    color: var(--ink-2);
    border: 1px solid var(--border);
    border-radius: 4px;
    padding: 0 0.3rem;
    margin-left: 0.3rem;
  }
</style>
