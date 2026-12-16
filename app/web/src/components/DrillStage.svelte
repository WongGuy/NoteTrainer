<script lang="ts">
  // The stage every drill page shares: start screen, paused screen, the queue of
  // notes to play (a scrolling lane, see NoteLane.svelte) and the detected-note bar.
  // Space starts, pauses and resumes. Playing a C arpeggio (C E G C, going up)
  // on the start screen also starts, so you need not reach for the keyboard.
  import type { Snippet } from 'svelte';
  import { audio, onDetector, startAudio } from '../lib/audio/engine.svelte';
  import { ArpeggioMatcher, arpeggio } from '../lib/arpeggio';
  import NoteLane from './NoteLane.svelte';
  import { laneRootPx } from '../lib/lane';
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
    /** Shown above the start button (e.g. the last round's results). */
    intro?: Snippet;
    /** Shown in the bottom bar while the drill runs (e.g. a round timer). */
    status?: Snippet;
  } = $props();

  let live = $derived(started && audio.status === 'running');

  // The stage is as tall as the running drill needs (the note lane plus the
  // detected-note bar) on every page and screen, so it doesn't jump on Start.
  let stageWidth = $state(0);
  let rootPx = $derived(laneRootPx(stageWidth - 45));

  async function begin() {
    // The click that pressed Start may already be starting audio (see below): wait for it.
    for (let i = 0; audio.status === 'starting' && i < 250; i++) await new Promise((r) => setTimeout(r, 20));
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

  // The page has had a click or key, so audio may start. Browsers keep this in
  // navigator.userActivation, which Svelte can't watch: mirror it in state, so
  // that the first click anywhere (say, on a round length) starts listening.
  let activated = $state(navigator.userActivation?.hasBeenActive ?? false);
  $effect(() => {
    if (activated) return;
    const on = () => (activated = true);
    const opts = { capture: true, once: true } as const;
    window.addEventListener('pointerdown', on, opts);
    window.addEventListener('keydown', on, opts);
    return () => {
      window.removeEventListener('pointerdown', on, opts);
      window.removeEventListener('keydown', on, opts);
    };
  });

  // Listen for the arpeggio without a click when that needs no prompt: the input
  // is chosen, the page has had a click or key (so audio may start), and for a
  // browser input the microphone is already allowed.
  $effect(() => {
    if (live || audio.status !== 'off' || audio.released || !local.input) return;
    if (!activated) return;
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

<div class="stage panel" bind:clientWidth={stageWidth} style:--root={`${rootPx}px`}>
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
    <NoteLane queue={view.queue} toneIdx={view.toneIdx} />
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
  /* Height of the running drill: padding, the note lane (see NoteLane.svelte)
     and the bottom bar. --root is the lane's note size, from the stage's width. */
  .stage {
    min-height: calc(2.4rem + var(--root) + 2rem + 1rem + 2.6rem);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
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
  .bottom {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 1rem;
    margin-top: 1rem;
  }
  .detected {
    flex: 1;
    min-width: 0;
    font-size: 1.8rem;
    font-weight: 700;
    min-height: 2.6rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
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
