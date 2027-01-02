<script lang="ts">
  // The stage every drill page shares: start screen, paused screen, the queue of
  // notes to play (a scrolling lane, see NoteLane.svelte) and the detected-note bar.
  // Space starts, pauses and resumes. Playing a C arpeggio (C E G C, in any order)
  // on the start or paused screen does too, so you need not reach for the keyboard.
  // While the tuner is open only the buttons do: neither tuning nor Space may start a drill.
  import type { Snippet } from 'svelte';
  import { audio, drillsHear, onDetector, startAudio } from '../lib/audio/engine.svelte';
  import { ArpeggioMatcher, arpeggio } from '../lib/arpeggio';
  import { blurAfterMouse } from '../lib/focus';
  import { AUDIO_LABEL } from '../lib/labels';
  import NoteLane from './NoteLane.svelte';
  import { laneRootPx } from '../lib/lane';
  import { currentInput } from '../lib/settings.svelte';
  import type { StageView } from '../lib/session.svelte';
  import { asShown } from '../../../shared/theory';

  let {
    view,
    started,
    onStart,
    onTogglePause,
    onEnd,
    startLabel = 'Start',
    startDisabled = false,
    wide = false,
    promptHeight = 'calc(var(--root) + 2rem)',
    intro,
    prompt,
    status,
  }: {
    view: StageView;
    /** The drill is under way (the queue shows once audio is running too). */
    started: boolean;
    /** Called once the audio input is running. */
    onStart: () => void;
    onTogglePause: () => void;
    /** End session, on the pause screen. Required, so every drill has it. */
    onEnd: () => void;
    /** The start button before a session; one under way always says Resume. */
    startLabel?: string;
    /** Nothing to drill yet: the start button is greyed out (onStart must still refuse). */
    startDisabled?: boolean;
    /** The start screen spans the stage's width (e.g. for a results chart). */
    wide?: boolean;
    /** CSS height of `prompt`; --root is the note lane's note size. Default: the note lane's. */
    promptHeight?: string;
    /** Shown above the start button (e.g. the last round's results). */
    intro?: Snippet;
    /** What to play, shown in place of the note lane while the drill runs. */
    prompt?: Snippet;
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
   * from Start, which the button becomes once audio is running.
   */
  export async function begin() {
    // The click may already be starting audio (see below): wait for it.
    const waits = audio.status === 'starting';
    for (let i = 0; audio.status === 'starting' && i < 250; i++) await new Promise((r) => setTimeout(r, 20));
    if (waits && audio.tunerMode) return; // opened meanwhile
    if (audio.status !== 'running') await startAudio();
    else onStart();
  }

  /** Clicks do nothing while audio starts; the button isn't disabled for it, so it stays lit under the pointer. */
  function press(e: MouseEvent & { currentTarget: HTMLButtonElement }) {
    blurAfterMouse(e);
    if (audio.status !== 'starting') void begin();
  }

  // Start or resume by arpeggio: always C E G C.
  const arp = arpeggio('C');
  let arpPlayed = $state<boolean[]>([]);
  /** What the arpeggio does now; null while drilling, tuning or without audio. */
  let arpAction = $derived.by(() => {
    if (!currentInput() || !drillsHear()) return null;
    if (!live) return 'start';
    return view.paused ? 'resume' : null;
  });

  $effect(() => {
    const action = arpAction;
    if (!action) return;
    const matcher = new ArpeggioMatcher(arp);
    arpPlayed = [...matcher.played];
    return onDetector((ev) => {
      if (ev.kind !== 'note') return;
      const done = matcher.onNote(ev.midi);
      arpPlayed = [...matcher.played];
      if (!done) return;
      if (action === 'start') void begin();
      else onTogglePause();
    });
  });

  // Audio never starts on its own: after each page load the user starts it once
  // (Start Audio here, or in Settings). It then keeps running across pages.

  function onKey(e: KeyboardEvent) {
    if (e.code !== 'Space' || e.repeat) return;
    const t = e.target as HTMLElement;
    if (t.closest('input, select, textarea, button')) return;
    e.preventDefault();
    if (audio.tunerMode) return;
    if (!live) void begin();
    else onTogglePause();
  }
</script>

<svelte:window onkeydown={onKey} />

{#snippet arpNotes()}
  <span class="arp-notes"
    >{#each arp.notes as n, i}<span class:done={arpPlayed[i]}
        >{i === arp.notes.length - 1 ? n[0].toLowerCase() + n.slice(1) : n}</span
      >{/each}</span
  >
{/snippet}

<!-- What Start and Resume both show: the action, and below it the ways to do it. -->
{#snippet action(label: string)}
  <span class="start-label">{label}</span>
  <span class="start-help" class:blank={audio.tunerMode}>Click, ⎵, or {@render arpNotes()}</span>
{/snippet}

<div class="stage panel" bind:clientWidth={stageWidth} style:--root={`${rootPx}px`} style:--prompt={promptHeight}>
  {#if !live}
    <div class="start" class:wide>
      {#if !currentInput()}
        <p>{AUDIO_LABEL.notSetUp}</p>
        <a class="button primary" href="#/settings">{AUDIO_LABEL.configure}</a>
      {:else}
        {@render intro?.()}
        <button
          class="primary big"
          onclick={press}
          disabled={audio.status === 'running' && startDisabled}
          aria-disabled={audio.status === 'starting'}
        >
          {#if audio.status === 'running'}
            {@render action(started ? 'Resume' : startLabel)}
          {:else}
            <span class="start-label">{AUDIO_LABEL.start}</span>
            <!-- Always there, so the button is as tall as Start. -->
            <span class="start-help">{#if audio.status === 'starting'}{AUDIO_LABEL.starting}{:else}&nbsp;{/if}</span>
          {/if}
        </button>
        {#if audio.status === 'error'}<p class="error" role="alert">{audio.error}</p>{/if}
      {/if}
    </div>
  {:else if view.paused}
    <div class="paused">
      <h2>{view.autoPaused ? 'Auto-Paused' : 'Paused'}</h2>
      <button class="primary big" onclick={onTogglePause}>{@render action('Resume')}</button>
      <button class="end" onclick={onEnd}>End session</button>
    </div>
  {:else if prompt}
    {@render prompt()}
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
              {asShown(view.feedback.text)}
              <span class="oct">{asShown(view.feedback.octave)}{view.feedback.note ? ` · ${view.feedback.note}` : ''}</span>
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
    min-height: calc(2.4rem + var(--prompt) + 1rem + 2.6rem);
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
    gap: 0.75rem;
  }
  .paused h2 {
    font-size: 1.5rem;
    line-height: 1.25;
  }
  .paused .big {
    margin: 0;
  }
  /* As wide as Resume. */
  .paused .end {
    min-width: 17.5rem;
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
