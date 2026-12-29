<script lang="ts">
  import { ai } from '../../../shared/ai';
  import { onMount } from 'svelte';
  import { drillsHear } from '../lib/audio/engine.svelte';
  import { account } from '../lib/account.svelte';
  import {
    charts,
    currentChart,
    deleteChart,
    endSession,
    importCharts,
    session,
    setChart,
    startOrResume,
    steps,
    type ChartResult,
  } from '../lib/charts.svelte';
  import { ORDER_LABEL } from '../lib/labels';
  import { toggled } from '../lib/noteChoices';
  import { CHORD_PARTS, type ChordPart } from '../../../shared/chart';
  import { INTERVAL_NAMES } from '../../../shared/theory';
  import { TONE_ORDERS } from '../../../shared/types';
  import ChartSheet from '../components/ChartSheet.svelte';
  import ChordModeSwitch from '../components/ChordModeSwitch.svelte';
  import DrillStage from '../components/DrillStage.svelte';
  import GuestNote from '../components/GuestNote.svelte';
  import IntervalBreakdown from '../components/IntervalBreakdown.svelte';
  import NoteLane from '../components/NoteLane.svelte';
  import RoundPicker from '../components/RoundPicker.svelte';
  import RoundResults from '../components/RoundResults.svelte';
  import RoundTimer from '../components/RoundTimer.svelte';

  const PART_LABEL: Record<ChordPart, string> = { '1': '1', '3': '3', '5': '5', '7': '7', ext: ai('Ext') };

  const view = session.view;
  let cfg = $derived(charts.config);
  let chart = $derived(currentChart());
  let inRound = $derived(charts.phase === 'running');
  let startable = $derived(steps().length > 0);
  let locked = $derived(inRound ? ai('Chart is locked until session is ended') : undefined);
  /** The chord to play now, once the session is on screen. */
  let current = $derived(inRound && !view.paused ? view.queue[0]?.chord : undefined);

  let error = $state<string>();
  let confirming = $state(false);

  /** A forum post's links are only in the HTML that is copied with it. */
  function onPaste(e: ClipboardEvent & { currentTarget: HTMLInputElement }) {
    const { clipboardData: data } = e;
    if (!data) return;
    e.preventDefault();
    const [html, text] = [data.getData('text/html'), data.getData('text/plain')];
    error = importCharts(/ireal(b|book):\/\//.test(text) ? text : html);
    confirming = false;
  }

  const minor = (key: string) => key.replace('-', 'm');

  function details({ title, parts }: ChartResult): string[] {
    return [title, ai(`tones ${parts.map((p) => PART_LABEL[p].toLowerCase()).join(' ')}`)];
  }

  onMount(() => {
    session.attach();
    return () => session.detach();
  });

  $effect(() => {
    if (!drillsHear()) session.suspend();
  });
</script>

<div class="page">
  <DrillStage
    {view}
    started={inRound}
    onStart={startOrResume}
    onTogglePause={() => session.togglePause()}
    onEnd={endSession}
    startLabel={charts.phase === 'done' ? 'Again' : 'Start'}
    startDisabled={!inRound && !startable}
    wide={charts.phase === 'done' && charts.summary != null}
    tones
  >
    {#snippet intro()}
      {#if charts.phase === 'done' && charts.summary}
        {#key charts.summary}
          <RoundResults result={charts.summary} details={details(charts.summary)} countsTitle={ai('right / wrong note')}>
            <IntervalBreakdown history={charts.summary.history} names={INTERVAL_NAMES} />
          </RoundResults>
        {/key}
      {:else if chart && !startable}
        <p class="error" role="status">{ai('Chart contains no tones that match your settings.')}</p>
      {/if}
      {#if !inRound}
        <RoundPicker value={cfg} onChange={setChart}><ChordModeSwitch /></RoundPicker>
      {/if}
    {/snippet}
    {#snippet prompt()}
      <NoteLane queue={view.queue} toneIdx={view.toneIdx} missed={view.missed} />
    {/snippet}
    {#snippet status()}
      <RoundTimer limit={charts.limit} msLeft={charts.msLeft} msPlayed={charts.msPlayed} right={view.correct} wrong={view.wrong} />
    {/snippet}
  </DrillStage>

  <section class="panel" aria-label={ai('Chart')}>
    <div class="head">
      {#if chart}
        <select
          class="songs"
          aria-label={ai('Chart')}
          title={locked}
          disabled={inRound}
          value={chart.id}
          onchange={(e) => {
            setChart({ chart: e.currentTarget.value });
            confirming = false;
          }}
        >
          {#each charts.list as c (c.id)}<option value={c.id}>{c.title}</option>{/each}
        </select>
        <span class="muted">{[chart.composer, minor(chart.key)].filter(Boolean).join(' · ')}</span>
        {#if !inRound}
          {#if confirming}
            <button class="ghost small danger" onclick={() => { deleteChart(chart.id); confirming = false; }}>{ai('Delete')}</button>
            <button class="ghost small" onclick={() => (confirming = false)}>{ai('Cancel')}</button>
          {:else}
            <button class="ghost small" onclick={() => (confirming = true)}>{ai('Delete Chart')}</button>
          {/if}
        {/if}
      {/if}
      <input
        class="paste"
        type="text"
        value=""
        placeholder={ai('Paste iReal Pro chart')}
        aria-label={ai('Paste iReal Pro chart')}
        title={locked}
        disabled={inRound}
        onpaste={onPaste}
        oninput={(e) => {
          // Dropped or typed: read it once it holds a link.
          if (!/ireal(b|book):\/\//.test(e.currentTarget.value)) return;
          error = importCharts(e.currentTarget.value);
          e.currentTarget.value = '';
        }}
      />
    </div>
    {#if error}<p class="error" role="alert">{error}</p>{/if}

    {#if chart}
      <div class="controls" title={locked}>
        <div class="group" role="group" aria-label={ai('Tones')}>
          <span class="lbl">{ai('Tones')}</span>
          <span class="picks">
            {#each CHORD_PARTS as p}
              {@const on = cfg.parts.includes(p)}
              <button class:on aria-pressed={on} disabled={inRound} onclick={() => setChart({ parts: toggled(cfg.parts, p, CHORD_PARTS) as ChordPart[] })}>{PART_LABEL[p]}</button>
            {/each}
          </span>
        </div>
        <div class="group" role="group" aria-label={ai('Tone order')}>
          <span class="lbl">{ai('Order')}</span>
          <span class="seg small">
            {#each TONE_ORDERS as o}
              <button class:sel={cfg.order === o} aria-pressed={cfg.order === o} disabled={inRound} onclick={() => setChart({ order: o })}>{ORDER_LABEL[o]}</button>
            {/each}
          </span>
        </div>
      </div>
      {#key chart.id}<ChartSheet bars={chart.bars} current={current && { bar: current.bar, index: current.index }} />{/key}
    {/if}
  </section>

  {#if !account.user && !account.checking}<GuestNote />{/if}
</div>

<style>
  .page {
    display: flex;
    flex-direction: column;
    gap: 2rem;
  }
  .panel {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }
  .panel > p {
    margin: 0;
  }
  .head,
  .controls {
    display: flex;
    align-items: center;
    gap: 0.6rem 1rem;
    flex-wrap: wrap;
  }
  .controls {
    column-gap: 1.6rem;
  }
  .songs {
    max-width: 24rem;
  }
  .paste {
    margin-left: auto;
    width: 17rem;
  }
  .songs:disabled,
  .paste:disabled {
    opacity: 0.33;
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
  .picks {
    grid-auto-flow: column;
    padding: 0.2rem;
  }
  .picks button {
    font-size: 0.8rem;
    padding: 0.25em 0.7em;
  }
  button.small {
    font-size: 0.85rem;
    padding: 0.3rem 0.7rem;
  }
</style>
