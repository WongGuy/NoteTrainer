<script lang="ts">
  import { ai } from '../../../shared/ai';
  import { onMount } from 'svelte';
  import { askWays, audio, drillsHear, setRinging } from '../lib/audio/engine.svelte';
  import {
    CHART_ASKS,
    chartAsk,
    charts,
    currentChart,
    currentPlaylist,
    editChart,
    endSession,
    isFavorite,
    listed,
    playlists,
    session,
    setChart,
    setPlaylist,
    startOrResume,
    steps,
    toggleFavorite,
    transposeChart,
    writtenKey,
    type ChartResult,
  } from '../lib/charts.svelte';
  import { blurAfterMouse } from '../lib/focus';
  import { instrument } from '../lib/settings.svelte';
  import { CHART_ASK_LABEL, ORDER_LABEL } from '../lib/labels';
  import { toggled } from '../lib/noteChoices';
  import { CHORD_PARTS, keyName, sections, type BarRange, type ChordPart } from '../../../shared/chart';
  import { INSTRUMENTS } from '../../../shared/instruments';
  import { INTERVAL_NAMES, asShown } from '../../../shared/theory';
  import { CHART_GOALS, TONE_ORDERS } from '../../../shared/types';
  import ChartAdd from '../components/ChartAdd.svelte';
  import ChartDelete from '../components/ChartDelete.svelte';
  import ChartEditor from '../components/ChartEditor.svelte';
  import ChartImport from '../components/ChartImport.svelte';
  import ChartKey from '../components/ChartKey.svelte';
  import ChartPicker from '../components/ChartPicker.svelte';
  import ChartSheet from '../components/ChartSheet.svelte';
  import ChordLane from '../components/ChordLane.svelte';
  import DrillStage from '../components/DrillStage.svelte';
  import IntervalBreakdown from '../components/IntervalBreakdown.svelte';
  import NoteLane from '../components/NoteLane.svelte';
  import RoundPicker from '../components/RoundPicker.svelte';
  import RoundResults from '../components/RoundResults.svelte';
  import RoundTimer from '../components/RoundTimer.svelte';

  const PART_LABEL: Record<ChordPart, string> = { '1': '1', '3': '3', '5': '5', '7': '7', ext: ai('Ext') };

  const view = session.view;
  let cfg = $derived(charts.config);
  let chart = $derived(currentChart());
  let playlist = $derived(currentPlaylist());
  let names = $derived(playlists());
  let inRound = $derived(charts.phase === 'running');
  let chords = $derived(chartAsk() === 'chords');
  let live = $derived(inRound && audio.status === 'running');
  let startable = $derived(steps().length > 0);
  let result = $derived(charts.phase === 'done' ? charts.summary : null);
  let parts = $derived(chart ? sections(chart.bars) : []);
  /** The bars were set by hand. */
  let custom = $derived(cfg.range != null && (cfg.custom || !parts.some((p) => same(p.range, cfg.range))));
  /** The chord to play now, once the session is on screen. */
  let current = $derived(live && !view.paused ? view.queue[0]?.chord : undefined);

  let error = $state<string>();
  let stageHeight = $state(0);

  const same = (a: BarRange | null, b: BarRange | null) => a?.[0] === b?.[0] && a?.[1] === b?.[1];

  /** Charts were changed; `e`: what went wrong, if anything. */
  function changed(e?: string) {
    error = e;
  }

  function details(r: ChartResult): string[] {
    const asked = r.ask === 'chords' ? CHART_ASK_LABEL.chords.toLowerCase() : ai(`tones ${r.parts.map((p) => PART_LABEL[p].toLowerCase()).join(' ')}`);
    return [r.title, ...(r.part ? [/^\d/.test(r.part) ? ai(`bars ${r.part}`) : ai(`section ${r.part}`)] : []), asked];
  }

  onMount(() => {
    session.attach();
    return () => {
      session.detach();
      void askWays([]);
      void setRinging(false);
    };
  });

  $effect(() => void setRinging(chords));

  /** The ways to play the chord a strum is for. */
  let ways = $derived(inRound && !view.paused ? view.queue[0]?.ways : undefined);
  $effect(() => void askWays(ways?.sounds ?? []));

  $effect(() => {
    if (!drillsHear()) session.suspend();
  });
</script>

{#if charts.draft}
  <ChartEditor />
{:else if !chart}
  <div class="empty">
    <button class="primary big" onclick={() => editChart()}><span class="start-label">{ai('New Chart')}</span></button>
    <ChartImport onError={changed} />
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
        promptHeight={chords ? undefined : 'calc(var(--root) * 1.12 + 0.4rem)'}
      >
        {#snippet intro()}
          {#if result}
            {#key result}
              {#if result.ask === 'chords'}
                <RoundResults
                  {result}
                  details={details(result)}
                  countsTitle={ai('right / wrong')}
                  historyTitle={ai('chord history')}
                  historyToggle={ai('Toggle chord history')}
                >
                  <IntervalBreakdown history={result.kinds} names={[...new Set(result.kinds.map((k) => k.name))]} title={ai('chord')} />
                </RoundResults>
              {:else}
                <RoundResults {result} details={details(result)} countsTitle={ai('right / wrong note')}>
                  <IntervalBreakdown history={result.history} names={INTERVAL_NAMES} />
                </RoundResults>
              {/if}
            {/key}
          {/if}
          {#if !inRound}
            <RoundPicker value={cfg} goals={CHART_GOALS} onChange={setChart}>
              {#if instrument() === 'guitar'}
                <span class="seg" role="group" aria-label={ai('Ask for')}>
                  {#each CHART_ASKS as a}
                    <button class:sel={cfg.ask === a} aria-pressed={cfg.ask === a} onclick={() => setChart({ ask: a })}>{CHART_ASK_LABEL[a]}</button>
                  {/each}
                </span>
              {/if}
            </RoundPicker>
            {#if !startable}<p class="error" role="status">{ai('Bars contain no tones that match your settings.')}</p>{/if}
          {/if}
        {/snippet}
        {#snippet prompt()}
          <!-- Smaller than elsewhere: the chart below has to fit on screen too. -->
          {#if chords}
            <div class="chords">
              <ChordLane tuning={INSTRUMENTS.guitar.tuning} queue={view.queue.slice(0, 3)} picked={view.picked} shown={view.shown} byFret lastWay={view.lastWay} />
            </div>
          {:else}
            <NoteLane queue={view.queue} toneIdx={view.toneIdx} missed={view.missed} size={0.6} />
          {/if}
        {/snippet}
        {#snippet status()}
          <RoundTimer
            limit={charts.limit}
            msLeft={charts.msLeft}
            msPlayed={charts.msPlayed}
            right={view.correct}
            wrong={view.wrong}
            share={charts.goal != null ? Math.min(1, charts.right / charts.goal) : undefined}
          />
        {/snippet}
      </DrillStage>
    </div>

    <section class="panel" aria-label={ai('Chart')} style:--above={live ? `${stageHeight}px` : undefined}>
      <div class="top">
        <div class="line">
          {#if inRound}
            <h2>{chart.title}</h2>
            <span class="muted">{[chart.composer, asShown(keyName(chart.key))].filter(Boolean).join(' · ')}</span>
          {:else}
            {#if names.length}
              <select
                aria-label={ai('Playlist')}
                value={playlist ?? ''}
                onchange={(e) => setPlaylist(e.currentTarget.value || null)}
              >
                <option value="">{ai('All Charts')}</option>
                {#each names as name (name)}<option value={name}>{name}</option>{/each}
              </select>
            {/if}
            <ChartPicker list={listed()} {chart} onPick={(id) => setChart({ chart: id })} />
            <button
              class="icon-button"
              class:active={isFavorite(chart)}
              aria-pressed={isFavorite(chart)}
              aria-label={ai('Favorite')}
              title={ai('Favorite')}
              onclick={(e) => {
                changed(toggleFavorite(chart.id));
                blurAfterMouse(e);
              }}
            >
              <svg viewBox="0 0 24 24" class:line={!isFavorite(chart)} aria-hidden="true">
                <path stroke-linejoin="round" d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4-5.7-3.1-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z" />
              </svg>
            </button>
            {#if chart.composer}<span class="muted">{chart.composer}</span>{/if}
            {#if chart.key}<ChartKey key={chart.key} written={writtenKey()} onPick={(key) => changed(transposeChart(chart.id, key))} />{/if}
            <span class="icons">
              <button class="icon-button" aria-label={ai('Edit Chart')} title={ai('Edit Chart')} onclick={() => editChart(chart)}>
                <svg class="line" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linejoin="round" d="M4 20l1-4.5L16.5 4l3.5 3.5L8.5 19zM14 6.5l3.5 3.5" /></svg>
              </button>
              <ChartDelete id={chart.id} {playlist} />
            </span>
          {/if}
        </div>
        {#if !inRound}<ChartAdd onAdded={() => changed()} />{/if}
      </div>
      {#if error && !inRound}<p class="error" role="alert">{error}</p>{/if}

      {#if !inRound}
        <div class="line controls">
          {#if !chords}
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
          {/if}
          <span class="group">
            <span class="lbl">{ai('Bars')}</span>
            <span class="seg small" role="group" aria-label={ai('Bars')}>
              <button class:sel={!cfg.range} aria-pressed={!cfg.range} onclick={() => setChart({ range: null })}>{ai('All')}</button>
              {#each parts as p}
                {@const on = !custom && same(p.range, cfg.range)}
                <button class:sel={on} aria-pressed={on} onclick={() => setChart({ range: p.range, custom: false })}>{p.name}</button>
              {/each}
              <!-- Starts from the bars picked now. -->
              <button class:sel={custom} aria-pressed={custom} onclick={() => setChart({ range: cfg.range ?? [0, chart.bars.length - 1], custom: true })}>{ai('Custom')}</button>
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
          onRange={inRound ? undefined : (range) => setChart({ range, custom: true })}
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
  /* Smaller than on the Chords page, for the same reason. */
  .chords {
    width: 100%;
    max-width: 54rem;
    margin: 0 auto;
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
    max-width: 14rem;
  }
  /* What adds a chart stays at the right when the rest wraps. */
  .top {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 1rem;
  }
  .icons {
    display: flex;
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
</style>
