<script lang="ts">
  // The stage every drill page shares: start screen, paused screen, the queue of
  // notes to play (a scrolling lane, see NoteLane.svelte) and the detected-note bar.
  // Space starts, pauses and resumes. Playing a C arpeggio (C E G C, in any order)
  // on the start screen also starts, so you need not reach for the keyboard.
  import type { Snippet } from 'svelte';
  import { audio, onDetector, startAudio } from '../lib/audio/engine.svelte';
  import { ArpeggioMatcher, arpeggio } from '../lib/arpeggio';
  import NoteLane from './NoteLane.svelte';
  import { laneRootPx } from '../lib/lane';
  import { currentInput } from '../lib/settings.svelte';
  import type { StageView } from '../lib/session.svelte';

  let {
    view,
    started,
    onStart,
    onTogglePause,
    onEnd,
    endLabel = 'End session',
    startLabel = 'Start',
    startDisabled = false,
    wide = false,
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
    /** Nothing to drill yet: the start button is greyed out (onStart must still refuse). */
    startDisabled?: boolean;
    /** The start screen spans the stage's width (e.g. for a results chart). */
    wide?: boolean;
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

  /**
   * With audio off, the button (and Space) only starts audio; the drill starts
   * from the Start button that replaces it once audio is running.
   */
  async function begin() {
    // The click may already be starting audio (see below): wait for it.
    for (let i = 0; audio.status === 'starting' && i < 250; i++) await new Promise((r) => setTimeout(r, 20));
    if (audio.status !== 'running') await startAudio();
    else onStart();
  }

  // Start-by-arpeggio: always C E G C.
  const arp = arpeggio('C');
  let arpPlayed = $state<boolean[]>([]);
  let listening = $derived(!live && !!currentInput() && audio.status === 'running');

  $effect(() => {
    if (!listening) return;
    const matcher = new ArpeggioMatcher(arp);
    arpPlayed = [...matcher.played];
    return onDetector((ev) => {
      if (ev.kind !== 'note') return;
      const done = matcher.onNote(ev.midi);
      arpPlayed = [...matcher.played];
      if (done) void begin();
    });
  });

  // Listen for the arpeggio from page load, with no click, whenever that needs no
  // prompt: the input is chosen, and for a browser input the microphone is
  // already allowed. (The helper needs no click at all; for the microphone, see
  // BrowserInput: if a browser holds audio until a click, it resumes on the first.)
  $effect(() => {
    const sel = currentInput();
    if (live || audio.status !== 'off' || audio.released || !sel) return;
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
    <div class="start" class:wide>
      {#if !currentInput()}
        <p>Audio not set up.</p>
        <a class="button primary" href="#/settings">Configure Audio</a>
      {:else}
        {@render intro?.()}
        {#if audio.status === 'running'}
          <button class="primary big" onclick={begin} disabled={startDisabled}>
            <span class="start-label">{startLabel}</span>
            <span class="start-help"
              >Click, ⎵, or <span class="arp-notes"
                >{#each arp.notes as n, i}<span class:done={arpPlayed[i]}>{n}</span>{/each}</span
              ></span
            >
          </button>
        {:else}
          <button class="primary big" onclick={begin} disabled={audio.status === 'starting'}>
            <span class="start-label">{audio.status === 'starting' ? 'Starting audio...' : 'Start Audio'}</span>
          </button>
        {/if}
        {#if audio.status === 'error'}<p class="error" role="alert">{audio.error}</p>{/if}
      {/if}
    </div>
  {:else if view.paused}
    <div class="paused">
      <span class="big-word">Paused</span>
      {#if view.autoPaused}<span class="muted">Auto-Paused</span>{/if}
      <span class="muted">Pick note or ⎵ to continue</span>
      <div class="pause-actions">
        {#if onEnd}<button onclick={onEnd}>{endLabel}</button>{/if}
        <button class="primary" onclick={onTogglePause}>Resume</button>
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
              <span class="sr">detected note</span>
            </span>
          {/key}
        {/if}
      </div>
      {@render status?.()}
      {#if !view.paused}<button onclick={onTogglePause}>Pause</button>{/if}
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
    padding: 1.2rem 0;
  }
  .start {
    margin: auto;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.8rem;
  }
  .start.wide {
    margin: auto 0;
    align-self: stretch;
  }
  .start p {
    margin: 0;
  }
  /* One big button: the action, and below it the ways to press it. */
  .big {
    flex-direction: column;
    gap: 0.35rem;
    min-width: 16rem;
    padding: 1.1rem 2.5rem 0.9rem;
    margin: 1.6rem 0;
  }
  .start-label {
    font-size: 1.8rem;
    line-height: 1;
  }
  .start-help {
    font-size: 0.8rem;
    opacity: 0.75;
  }
  .arp-notes {
    display: inline-flex;
    gap: 0.35em;
  }
  .arp-notes .done {
    text-decoration: underline;
    text-decoration-thickness: 2px;
    text-underline-offset: 3px;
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
  .big-word {
    font-size: clamp(2.5rem, 7vw, 4.5rem);
    font-weight: 400;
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
    font-weight: 400;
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
    font-weight: 400;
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
</style>
