<script lang="ts">
  import { audio, releaseAudio } from '../lib/audio/engine.svelte';
  import Meter from './Meter.svelte';
  import { midiName } from '../../../shared/theory';
  import { ai } from '../../../shared/ai';

  const MAX_LABEL = 20;
  const shorten = (t: string) => (t.length > MAX_LABEL ? `${t.slice(0, MAX_LABEL).trimEnd()}…` : t);

  /** The last detected note stays this long, then fades. */
  const NOTE_HOLD_MS = 2000;
  let noteShown = $state(false);
  $effect(() => {
    if (!audio.lastNote) return;
    noteShown = true;
    const t = setTimeout(() => (noteShown = false), NOTE_HOLD_MS);
    return () => clearTimeout(t);
  });
</script>

<div class="status" title={audio.error || ''}>
  {#if audio.status === 'running' && audio.info}
    <button
      class="dot on"
      title="Release input device"
      aria-label="Release input device"
      onclick={releaseAudio}
    ></button>
    <span class="label" title={audio.info.label.length > MAX_LABEL ? audio.info.label : undefined}
      >{shorten(audio.info.label)}</span
    >
    {#if audio.dropouts}<span class="muted num detail">{audio.dropouts} dropouts</span>{/if}
    <Meter levelDb={audio.levelDb} gateDb={audio.gateDb} width={70} />
    <span class="last-note num" class:shown={noteShown} aria-label={ai('detected note')} aria-live="off"
      >{audio.lastNote ? midiName(audio.lastNote.midi) : ''}</span
    >
  {:else if audio.status === 'starting'}
    <span class="dot" aria-hidden="true"></span><span class="muted">Starting audio…</span>
  {:else if audio.status === 'error'}
    <span class="dot err" aria-hidden="true"></span><span class="error">Audio error</span>
  {:else if audio.released}
    <span class="dot" aria-hidden="true"></span><span class="muted">Device released</span>
  {:else}
    <a class="button configure" href="#/settings">Configure Audio</a>
  {/if}
</div>

<style>
  .status {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.85rem;
    min-width: 0;
    flex: 0 1 auto;
    overflow: hidden;
    /* Room for the release dot's hover ring, which overflow would clip. */
    padding: 4px 0 4px 4px;
  }
  /* A lone button doesn't shrink (it would be cut off); the header wraps instead. */
  .status:has(.configure) {
    flex: none;
  }
  .configure {
    font-size: 0.85rem;
    padding: 0.3rem 0.7rem;
    white-space: nowrap;
  }
  .label,
  .detail {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }
  .label {
    flex: 0 1 auto;
  }
  .last-note {
    flex: none;
    /* Room for the longest name (C#/Db4), so the meter stays put. */
    width: 6ch;
    font-weight: 600;
    color: var(--text-color);
    opacity: 0;
    transition: opacity 0.8s;
  }
  .last-note.shown {
    opacity: 1;
    transition: none;
  }
  .detail {
    flex: 0 2 auto;
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--ink-3);
    flex: none;
  }
  .dot.on {
    background: var(--good);
  }
  button.dot {
    padding: 0;
    border: none;
    cursor: pointer;
    position: relative;
    outline-offset: 2px;
    box-shadow: 0 0 0 4px transparent;
    transition: box-shadow 0.12s;
  }
  /* Bigger hit area than the 8px dot itself. */
  button.dot::before {
    content: '';
    position: absolute;
    inset: -6px;
  }
  button.dot:hover,
  button.dot:focus-visible {
    box-shadow: 0 0 0 4px color-mix(in srgb, var(--good) 30%, transparent);
  }
  .dot.err {
    background: var(--bad);
  }
</style>
