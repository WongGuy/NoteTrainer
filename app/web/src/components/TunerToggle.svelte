<script lang="ts">
  // The tuning fork in the header: opens and closes the tuner's window. While it
  // is open the drills pause and hear nothing (see setTunerMode); closing it leaves
  // them paused. It closes on a second click, on Escape, or when a drill is started
  // or resumed by its button.
  import { audio, setTunerMode } from '../lib/audio/engine.svelte';
  import { blurAfterMouse } from '../lib/focus';
  import { TUNER_LABEL } from '../lib/labels';
  import Tuner from './Tuner.svelte';

  function toggle(e: MouseEvent & { currentTarget: HTMLButtonElement }) {
    void setTunerMode(!audio.tunerMode);
    blurAfterMouse(e);
  }
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && audio.tunerMode && setTunerMode(false)} />

<div class="wrap">
  <button
    class="icon-button"
    class:active={audio.tunerMode}
    title={TUNER_LABEL}
    aria-label={TUNER_LABEL}
    aria-expanded={audio.tunerMode}
    onclick={toggle}
  >
    <svg class="line" viewBox="0 0 24 24" aria-hidden="true"><path d="M8.5 2v10a3.5 3.5 0 0 0 7 0V2M12 15.5V22" /></svg>
  </button>
  {#if audio.tunerMode}
    <div class="window" role="dialog" aria-label={TUNER_LABEL}><Tuner /></div>
  {/if}
</div>

<style>
  .wrap {
    position: relative;
    display: flex;
  }
  .window {
    position: absolute;
    right: 0;
    top: calc(100% + 0.75rem);
    z-index: 900;
    width: min(24rem, calc(100vw - 2rem));
    padding: 1.5rem;
    white-space: normal;
    background: var(--bg-color);
    border-radius: var(--roundness);
    box-shadow:
      0 0 0 2px var(--sub-alt-color),
      0 0.5rem 2rem rgb(0 0 0 / 0.5);
  }
  /* Narrow: the header wraps, so hang from the page's edges instead of the icon. */
  @media (max-width: 900px) {
    .wrap {
      position: static;
    }
    .window {
      right: 0;
    }
  }
</style>
