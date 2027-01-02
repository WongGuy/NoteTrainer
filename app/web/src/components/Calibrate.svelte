<script lang="ts">
  // Calibration's popup: what to play now, then the settings it found (see
  // lib/calibration.svelte.ts). Nothing is saved until Apply; closing it stops it.
  import { onDestroy, untrack } from 'svelte';
  import { ai } from '../../../shared/ai';
  import { INSTRUMENTS, stringNames } from '../../../shared/instruments';
  import { midiName, asShown } from '../../../shared/theory';
  import { PARAM_META, type ParamMeta } from '../lib/audio/params';
  import { applyCalibration, cal, closeCalibration, skipString, startStep, STEPS, type Step } from '../lib/calibration.svelte';
  import { instrument } from '../lib/settings.svelte';
  import Modal from './Modal.svelte';

  let { open = $bindable(false) }: { open: boolean } = $props();

  $effect(() => {
    if (!open) untrack(closeCalibration);
  });
  onDestroy(closeCalibration);

  const TODO: Record<Step, string> = {
    silence: ai('Mute strings'),
    normal: ai('Pick each open string'),
    soft: ai('Again, softly'),
    hand: ai('Slide hand along strings, no picking'),
  };
  /** Each step's Start takes the focus, so ⎵ works with the guitar in hand. */
  const focus = (el: HTMLElement) => el.focus();

  let step = $derived(STEPS.indexOf(cal.phase as Step));
  /** From the lowest string, as they are picked. */
  let names = $derived(stringNames(INSTRUMENTS[instrument()].tuning).reverse());

  let r = $derived(cal.result);
  let changed = $derived(r ? PARAM_META.filter((m) => r!.changes[m.key] !== undefined) : []);
  const show = (m: ParamMeta, v: number) => (m.toggle ? (v ? 'On' : 'Off') : `${v}${m.unit ? ` ${m.unit}` : ''}`);
</script>

{#snippet row(label: string, before: string, after: string)}
  <dt>{label}</dt>
  <dd>
    {#if before !== after}<span class="muted">{before} →</span>{/if}
    {after}
  </dd>
{/snippet}

<Modal bind:open title={ai('Calibrate')}>
  {#if cal.phase === 'error'}
    <p class="error" role="alert">{cal.error}</p>
    <button class="primary" onclick={closeCalibration}>{ai('Start Over')}</button>
  {:else if step >= 0 || cal.phase === 'working'}
    <div class="step">
      <div class="todo">
        <p role="status">{step >= 0 ? TODO[STEPS[step]] : ai('Testing settings...')}</p>
        {#if step >= 0}<span class="muted num">{step + 1} / {STEPS.length}</span>{/if}
      </div>
      {#if cal.phase === 'normal' || cal.phase === 'soft'}
        <div class="strings">
          {#each names as name, i}
            <span class={cal.strings[i] ?? ''} class:now={!cal.waiting && cal.strings.indexOf(null) === i}>{name}</span>
          {/each}
        </div>
      {/if}
      {#if step >= 0 && cal.waiting}
        <button class="primary" onclick={startStep} {@attach focus}>{ai('Start')}</button>
      {:else if cal.phase === 'normal' || cal.phase === 'soft'}
        <div class="foot">
          <span class="muted" aria-label="detected note">{cal.note === null ? '' : asShown(midiName(cal.note))}</span>
          <button class="ghost" onclick={skipString} disabled={!cal.strings.includes(null)}>{ai('Skip String')}</button>
        </div>
      {:else}
        <div class="bar" role="progressbar" aria-label={ai('progress')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(cal.progress * 100)}>
          <div style:width={`${cal.progress * 100}%`}></div>
        </div>
      {/if}
    </div>
  {:else if r}
    <dl class="num">
      {@render row(ai('Notes heard'), `${r.before.heard} / ${r.before.picks}`, `${r.after.heard} / ${r.after.picks}`)}
      {@render row(ai('False notes'), `${r.before.extra}`, `${r.after.extra}`)}
      {#if r.before.octave || r.after.octave}{@render row(ai('Wrong octave'), `${r.before.octave}`, `${r.after.octave}`)}{/if}
    </dl>
    {#if r.clipped}<p class="error">{ai('Input clipped. Turn down gain on audio interface.')}</p>{/if}
    {#if r.tooQuiet}<p class="error">{ai('Soft notes as quiet as background noise.')}</p>{/if}
    {#if changed.length}
      <dl class="num changes">
        {#each changed as m}{@render row(m.label, show(m, r.from[m.key]), show(m, r.changes[m.key]!))}{/each}
      </dl>
      <div class="buttons">
        <button onclick={() => (open = false)}>{ai('Cancel')}</button>
        <button
          class="primary"
          onclick={async () => {
            await applyCalibration();
            open = false;
          }}>{ai('Apply')}</button
        >
      </div>
    {:else}
      <p>{ai('No changes needed.')}</p>
      <button onclick={() => (open = false)}>{ai('Close')}</button>
    {/if}
  {/if}
</Modal>

<style>
  p {
    margin: 0;
  }
  /* As tall as the string steps, so the popup doesn't jump between steps. */
  .step {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    min-height: 10rem;
  }
  .step > button {
    margin-top: auto;
  }
  .todo {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 1rem;
  }
  .todo p {
    font-size: 1.25rem;
  }
  .todo span {
    white-space: nowrap;
  }
  .bar {
    height: 0.5rem;
    border-radius: var(--roundness);
    background: var(--sub-alt-color);
    overflow: hidden;
  }
  .bar div {
    height: 100%;
    background: var(--main-color);
  }
  .strings {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: 1fr;
    gap: 0.5rem;
    text-align: center;
  }
  .strings span {
    padding: 0.75rem 0;
    font-size: 1.5rem;
    line-height: 1;
    border-radius: var(--roundness);
    background: var(--sub-alt-color);
    color: var(--sub-color);
  }
  .strings .now {
    color: var(--text-color);
    box-shadow: inset 0 0 0 2px var(--main-color);
  }
  .strings .heard {
    background: var(--good-color);
    color: var(--bg-color);
  }
  .strings .skipped {
    text-decoration: line-through;
  }
  .foot {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .foot button {
    padding-inline: 0;
  }
  dl {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 0.35rem 1rem;
    margin: 0;
  }
  dt {
    color: var(--sub-color);
  }
  dd {
    margin: 0;
    text-align: right;
  }
  .changes {
    padding-top: 1rem;
    border-top: 1px solid var(--sub-alt-color);
  }
  .buttons {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.5rem;
  }
</style>
