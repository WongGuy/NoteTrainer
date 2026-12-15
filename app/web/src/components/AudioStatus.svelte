<script lang="ts">
  import { audio, releaseAudio } from '../lib/audio/engine.svelte';
  import Meter from './Meter.svelte';

  const median = (v: number[]) => (v.length ? [...v].sort((a, b) => a - b)[v.length >> 1] : null);
  let detect = $derived(median(audio.recentDetectMs));
</script>

<div class="status" title={audio.error || ''}>
  {#if audio.status === 'running' && audio.info}
    <button
      class="dot on"
      title="Release audio device"
      aria-label="Release audio device"
      onclick={releaseAudio}
    ></button>
    <span class="label">{audio.info.label}</span>
    <span class="muted num detail">
      {audio.info.kind === 'helper' ? 'ASIO' : 'browser'} · {(audio.info.sampleRate / 1000).toFixed(1)} kHz{audio.info
        .blockFrames
        ? ` · ${audio.info.blockFrames}`
        : ''}{detect != null ? ` · detect ${detect.toFixed(0)} ms` : ''}{audio.dropouts
        ? ` · ${audio.dropouts} dropouts`
        : ''}
    </span>
    <Meter levelDb={audio.levelDb} width={70} />
  {:else if audio.status === 'starting'}
    <span class="dot" aria-hidden="true"></span><span class="muted">Starting audio…</span>
  {:else if audio.status === 'error'}
    <span class="dot err" aria-hidden="true"></span><span class="error">Audio error</span>
  {:else}
    <span class="dot" aria-hidden="true"></span><span class="muted">{audio.released ? 'Audio released' : 'Audio off'}</span>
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
  }
  .label,
  .detail {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }
  .label {
    max-width: 14rem;
    flex: 0 1 auto;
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
