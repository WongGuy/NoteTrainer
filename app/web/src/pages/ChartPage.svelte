<script lang="ts">
  import { ai } from '../../../shared/ai';
  import { onMount } from 'svelte';
  import { audio, drillsHear } from '../lib/audio/engine.svelte';
  import {
    charts,
    currentChart,
    deleteChart,
    editChart,
    endSession,
    partName,
    session,
    setChart,
    startOrResume,
    steps,
    type ChartResult,
  } from '../lib/charts.svelte';
  import { ORDER_LABEL } from '../lib/labels';
  import { toggled } from '../lib/noteChoices';
  import { CHORD_PARTS, sections, type BarRange, type ChordPart } from '../../../shared/chart';
  import { INTERVAL_NAMES } from '../../../shared/theory';
  import { CHART_GOALS, TONE_ORDERS } from '../../../shared/types';
  import ChartEditor from '../components/ChartEditor.svelte';
  import ChartImport from '../components/ChartImport.svelte';
  import ChartLane from '../components/ChartLane.svelte';
  import ChartSheet from '../components/ChartSheet.svelte';
  import DrillStage from '../components/DrillStage.svelte';
  import IntervalBreakdown from '../components/IntervalBreakdown.svelte';
  import RoundPicker from '../components/RoundPicker.svelte';
  import RoundResults from '../components/RoundResults.svelte';
  import RoundTimer from '../components/RoundTimer.svelte';

  const PART_LABEL: Record<ChordPart, string> = { '1': '1', '3': '3', '5': '5', '7': '7', ext: ai('Ext') };

  const view = session.view;
  let cfg = $derived(charts.config);
  let chart = $derived(currentChart());
  let inRound = $derived(charts.phase === 'running');
  let live = $derived(inRound && audio.status === 'running');
  let startable = $derived(steps().length > 0);
  let result = $derived(charts.phase === 'done' ? charts.summary : null);
  let parts = $derived(chart ? sections(chart.bars) : []);
  /** The bars picked are no one section: named beside them. */
  let custom = $derived(chart && cfg.range && !parts.some((p) => same(p.range, cfg.range)) ? partName(chart.bars, cfg.range) : null);
  /** The chord to play now, once the session is on screen. */
  let current = $derived(live && !view.paused ? view.queue[0]?.chord : undefined);

  let error = $state<string>();
  let confirming = $state(false);
  let stageHeight = $state(0);

  const same = (a: BarRange | null, b: BarRange | null) => a?.[0] === b?.[0] && a?.[1] === b?.[1];
  const byline = (c: { composer: string; key: string }) => [c.composer, c.key.replace('-', 'm')].filter(Boolean).join(' · ');

  function imported(e?: string) {
    error = e;
    confirming = false;
  }

  function details(r: ChartResult): string[] {
    const tones = ai(`tones ${r.parts.map((p) => PART_LABEL[p].toLowerCase()).join(' ')}`);
    return [r.title, ...(r.part ? [/^\d/.test(r.part) ? ai(`bars ${r.part}`) : ai(`section ${r.part}`)] : []), tones];
  }

  onMount(() => {
    session.attach();
    return () => session.detach();
  });

  $effect(() => {
    if (!drillsHear()) session.suspend();
  });
</script>

{#if charts.draft}
  <ChartEditor />
{:else if !chart}
  <div class="empty">
    <button class="primary big" onclick={() => editChart()}><span class="start-label">{ai('New Chart')}</span></button>
    <ChartImport onError={imported} />
    {#if error}<p class="error" role="alert">{error}</p>{/if}
  </div>
{:else}
  <div class="page">
    <!-- Stays on screen while a long chart scrolls under it. -->
    <div class="stage" class:live bind:clientHeight={stageHeight}>
      <DrillStage
        {view}
        started={inRound}
        onStart={startOrResume}
        onTogglePause={() => session.togglePause()}
        onEnd={endSession}
        startLabel={result ? 'Again' : 'Start'}
        startDisabled={!inRound && !startable}
        wide={result != null}
        promptHeight="calc(var(--root) * 1.11)"
      >
        {#snippet intro()}
          {#if result}
            {#key result}
              <RoundResults {result} details={details(result)} countsTitle={ai('right / wrong note')}>
                <IntervalBreakdown history={result.history} names={INTERVAL_NAMES} />
              </RoundResults>
            {/key}
          {/if}
          {#if !inRound}
            <RoundPicker value={cfg} goals={CHART_GOALS} onChange={setChart} />
            {#if !startable}<p class="error" role="status">{ai('Bars contain no tones that match your settings.')}</p>{/if}
          {/if}
        {/snippet}
        {#snippet prompt()}
          <ChartLane queue={view.queue} toneIdx={view.toneIdx} missed={view.missed} />
        {/snippet}
        {#snippet status()}
          <RoundTimer
            limit={charts.limit}
            msLeft={charts.msLeft}
            msPlayed={charts.msPlayed}
            right={view.correct}
            wrong={view.wrong}
            notes={charts.goal ?? undefined}
          />
        {/snippet}
      </DrillStage>
    </div>

    <section class="panel" aria-label={ai('Chart')} style:--above={live ? `${stageHeight}px` : undefined}>
      <div class="line">
        {#if inRound}
          <h2>{chart.title}</h2>
          <span class="muted">{byline(chart)}</span>
        {:else}
          <select
            aria-label={ai('Chart')}
            value={chart.id}
            onchange={(e) => {
              setChart({ chart: e.currentTarget.value });
              confirming = false;
            }}
          >
            {#each charts.list as c (c.id)}<option value={c.id}>{c.title}</option>{/each}
          </select>
          <span class="muted">{byline(chart)}</span>
          {#if confirming}
            <button
              class="small danger"
              onclick={() => {
                deleteChart(chart.id);
                confirming = false;
              }}>{ai('Delete')}</button
            >
            <button class="small" onclick={() => (confirming = false)}>{ai('Cancel')}</button>
          {:else}
            <button class="ghost small" onclick={() => editChart(chart)}>{ai('Edit Chart')}</button>
            <button class="ghost small" onclick={() => (confirming = true)}>{ai('Delete Chart')}</button>
          {/if}
          <span class="add">
            <button onclick={() => editChart()}>{ai('New Chart')}</button>
            <ChartImport onError={imported} />
          </span>
        {/if}
      </div>
      {#if error && !inRound}<p class="error" role="alert">{error}</p>{/if}

      {#if !inRound}
        <div class="line controls">
          <span class="group">
            <span class="lbl">{ai('Tones')}</span>
            <span class="picks" role="group" aria-label={ai('Tones')}>
              {#each CHORD_PARTS as p}
                {@const on = cfg.parts.includes(p)}
                <button class:on aria-pressed={on} onclick={() => setChart({ parts: toggled(cfg.parts, p, CHORD_PARTS) as ChordPart[] })}>{PART_LABEL[p]}</button>
              {/each}
            </span>
          </span>
          <span class="group">
            <span class="lbl">{ai('Order')}</span>
            <span class="seg small" role="group" aria-label={ai('Tone order')}>
              {#each TONE_ORDERS as o}
                <button class:sel={cfg.order === o} aria-pressed={cfg.order === o} onclick={() => setChart({ order: o })}>{ORDER_LABEL[o]}</button>
              {/each}
            </span>
          </span>
          <span class="group">
            <span class="lbl">{ai('Bars')}</span>
            <span class="seg small" role="group" aria-label={ai('Bars')}>
              <button class:sel={!cfg.range} aria-pressed={!cfg.range} onclick={() => setChart({ range: null })}>{ai('All')}</button>
              {#each parts as p}
                {@const on = same(p.range, cfg.range)}
                <button class:sel={on} aria-pressed={on} onclick={() => setChart({ range: p.range })}>{p.name}</button>
              {/each}
              {#if custom}<button class="sel num" aria-pressed="true">{custom}</button>{/if}
            </span>
          </span>
        </div>
      {/if}

      {#key chart.id}
        <ChartSheet
          bars={chart.bars}
          {current}
          range={cfg.range}
          marks={result?.chartId === chart.id ? result.marks : undefined}
          onRange={inRound ? undefined : (range) => setChart({ range })}
        />
      {/key}
    </section>
  </div>
{/if}

<style>
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding-top: 6rem;
  }
  .page {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
  }
  .stage.live {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--page);
  }
  .panel {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }
  .panel > p {
    margin: 0;
  }
  h2 {
    color: var(--ink);
  }
  .line {
    display: flex;
    align-items: center;
    gap: 0.6rem 1rem;
    flex-wrap: wrap;
  }
  .controls {
    column-gap: 1.6rem;
  }
  select {
    max-width: 24rem;
  }
  .add {
    margin-left: auto;
    display: flex;
    gap: 0.6rem;
  }
  .group {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .lbl {
    font-size: 0.8rem;
    color: var(--ink-2);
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
