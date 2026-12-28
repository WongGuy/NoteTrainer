<script lang="ts">
  // The audio input in the header, always one button: configure it, start it, or
  // (its live level showing) release it. Starting and releasing are one element, never
  // disabled, so it stays lit under the pointer while audio starts.
  import { audio, releaseAudio, startAudio } from '../lib/audio/engine.svelte';
  import { blurAfterMouse } from '../lib/focus';
  import { AUDIO_LABEL } from '../lib/labels';
  import { currentInput } from '../lib/settings.svelte';
  import Meter from './Meter.svelte';

  let live = $derived(audio.status === 'running' ? audio.info : null);

  function press(e: MouseEvent & { currentTarget: HTMLButtonElement }) {
    blurAfterMouse(e);
    if (live) releaseAudio();
    else if (audio.status !== 'starting') void startAudio();
  }
</script>

{#if audio.status === 'error'}
  <span class="audio-status failed error" title={audio.error}><span class="dot err" aria-hidden="true"></span>Audio error</span>
{:else if !live && !currentInput()}
  <a class="button audio-status" href="#/settings">{AUDIO_LABEL.configure}</a>
{:else}
  <button
    class="audio-status"
    class:live
    title={live?.label}
    aria-label={live ? 'Release input device' : undefined}
    aria-disabled={audio.status === 'starting'}
    onclick={press}
  >
    {#if live}
      <span class="dot on" aria-hidden="true"></span>
      <span class="level"><Meter levelDb={audio.levelDb} gateDb={audio.gateDb} width="100%" /></span>
    {:else}
      {audio.slowStart ? AUDIO_LABEL.starting : AUDIO_LABEL.start}
    {/if}
  </button>
{/if}

<style>
  /* Sits beside the Guitar | Bass switch, and looks like it. */
  .audio-status {
    flex: none;
    /* The same in every state: room for the longest label (Starting audio...). */
    width: calc(17ch + 1.4rem);
    font-size: 0.85rem;
    padding: 0.3rem 0.7rem;
    white-space: nowrap;
  }
  .live {
    /* As tall as the buttons with text. */
    min-height: calc(1.25em + 0.6rem);
    /* The meter's empty part, which would otherwise be the button's own color. */
    --surface-3: var(--bg-color);
  }
  .level {
    flex: 1;
  }
  .failed {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.5em;
    line-height: 1.25;
    background: var(--sub-alt-color);
    border-radius: var(--roundness);
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex: none;
  }
  .dot.on {
    background: var(--good);
  }
  .dot.err {
    background: var(--bad);
  }
</style>
