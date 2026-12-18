<script lang="ts">
  import { ai } from '../../../shared/ai';
  import { api } from '../lib/api';
  import { flush, guestAttempts } from '../lib/sync';
  import { statsFromRecords } from '../../../shared/stats';
  import { account } from '../lib/account.svelte';
  import TrendChart from '../components/TrendChart.svelte';
  import { instrument } from '../lib/settings.svelte';
  import type { StatsGroup, StatsRange, StatsResponse } from '../../../shared/types';

  const RANGES: { id: StatsRange; label: string }[] = [
    { id: 'today', label: ai('Today') },
    { id: '7d', label: ai('7 days') },
    { id: '30d', label: ai('30 days') },
    { id: 'all', label: ai('All time') },
  ];

  // Piano-style layout: naturals, and black-key columns holding the sharp and the flat.
  const KEYS: string[][] = [
    ['C'], ['C#', 'Db'], ['D'], ['D#', 'Eb'], ['E'], ['F'], ['F#', 'Gb'], ['G'], ['G#', 'Ab'], ['A'], ['A#', 'Bb'], ['B'],
  ];

  let range = $state<StatsRange>('7d');
  let data = $state<StatsResponse | null>(null);
  let error = $state('');
  let loading = $state(false);

  async function load() {
    const inst = instrument();
    if (!account.user) {
      // Guest: this browser session's answers, same math as the server.
      const mine = guestAttempts().filter((a) => (a.instrument ?? 'guitar') === inst);
      data = statsFromRecords(mine, range, new Date().getTimezoneOffset());
      return;
    }
    loading = true;
    error = '';
    try {
      await flush(); // include this session's answers
      data = await api<StatsResponse>('GET', `/api/stats?range=${range}&tz=${new Date().getTimezoneOffset()}&instrument=${inst}`);
    } catch (e) {
      error = (e as Error).message;
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    void range;
    void account.user;
    void instrument();
    if (!account.checking) void load();
  });

  const secs = (ms: number | null | undefined) => (ms == null ? '–' : (ms / 1000).toFixed(2));
  let byRoot = $derived(new Map((data?.byRoot ?? []).map((g) => [g.key, g])));
  let maxRoot = $derived(Math.max(1, ...(data?.byRoot ?? []).map((g) => g.medianMs ?? 0)));
  let maxInterval = $derived(Math.max(1, ...(data?.byInterval ?? []).map((g) => g.medianMs ?? 0)));

  function detail(g: StatsGroup | undefined) {
    if (!g) return ai('no answers');
    return ai(`${g.n} answered · ${g.wrong} wrong${g.timeouts ? ` · ${g.timeouts} timeouts` : ''}`);
  }
</script>

<div class="stats">
  {#if !account.user && !account.checking}
    <div class="panel guest">
      <span>
        <strong>{ai('Guest stats:')}</strong>
        <span class="muted"
          >{ai("only this browser session's answers, wiped when you close the tab. Sign in to keep your history.")}</span
        >
      </span>
      <a class="button primary" href="#/login">{ai('Sign in')}</a>
    </div>
  {/if}
  <div class="filters" role="tablist" aria-label={ai('Time range')}>
    {#each RANGES as r}
      <button role="tab" aria-selected={range === r.id} class:sel={range === r.id} onclick={() => (range = r.id)}>
        {r.label}
      </button>
    {/each}
    {#if loading}<span class="muted">{ai('Loading…')}</span>{/if}
    {#if error}<span class="error">{error}</span>{/if}
  </div>

  {#if data}
    <div class="tiles">
      <div class="tile"><span class="v num">{data.totals.n}</span><span class="k">{ai('Answered')}</span></div>
      <div class="tile"><span class="v num">{secs(data.totals.medianMs)}</span><span class="k">{ai('Median seconds')}</span></div>
      <div class="tile">
        <span class="v num">{data.totals.accuracy == null ? '–' : `${Math.round(data.totals.accuracy * 100)}%`}</span>
        <span class="k">{ai('Accuracy')}</span>
      </div>
      <div class="tile"><span class="v num">{data.totals.wrong}</span><span class="k">{ai('Wrong notes')}</span></div>
      <div class="tile"><span class="v num">{data.totals.timeouts}</span><span class="k">{ai('Timeouts (auto-pauses)')}</span></div>
    </div>

    <section class="panel">
      <h2>{ai('Median time by root')}</h2>
      <p class="muted sub">{ai('Seconds per answered tone; the bar shows how slow, relative to your slowest root.')}</p>
      <div class="keys">
        {#each KEYS as col}
          <div class="keycol" class:black={col.length === 2}>
            {#each col as key}
              {@const g = byRoot.get(key)}
              <div class="key" class:empty={!g} title={`${key}: ${detail(g)}`}>
                <span class="name">{key}</span>
                <span class="val num">{secs(g?.medianMs)}</span>
                <span class="bar"><span style:width={`${((g?.medianMs ?? 0) / maxRoot) * 100}%`}></span></span>
                <span class="n num">{g ? `${g.n}×` : ''}{g?.timeouts ? ` · ${g.timeouts}⏸` : ''}</span>
              </div>
            {/each}
          </div>
        {/each}
      </div>
    </section>

    <div class="two">
      <section class="panel">
        <h2>{ai('Median time by tone')}</h2>
        {#if data.byInterval.length === 0}
          <p class="muted">{ai('No answers yet.')}</p>
        {:else}
          <div class="bars">
            {#each data.byInterval as g}
              <div class="row" title={detail(g)}>
                <span class="lbl">{g.key}</span>
                <span class="track"><span class="fill" style:width={`${((g.medianMs ?? 0) / maxInterval) * 100}%`}></span></span>
                <span class="num val">{secs(g.medianMs)} s</span>
                <span class="num muted small">{detail(g)}</span>
              </div>
            {/each}
          </div>
        {/if}
      </section>
      <section class="panel">
        <h2>{ai('Median time per day')}</h2>
        <TrendChart days={data.daily} />
      </section>
    </div>
  {/if}
</div>

<style>
  .guest {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    font-size: 0.9rem;
  }
  .guest .button {
    flex: none;
  }
  .stats {
    display: flex;
    flex-direction: column;
    gap: 2.5rem;
  }
  .filters {
    display: flex;
    gap: 0.4rem;
    align-items: center;
  }
  .tiles {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: 0.75rem;
  }
  h2 {
    margin-bottom: 0.3rem;
  }
  .sub {
    margin: 0 0 0.8rem;
    font-size: 0.85rem;
  }
  .keys {
    display: grid;
    grid-template-columns: repeat(12, 1fr);
    gap: 4px;
  }
  .keycol {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .key {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    padding: 0.5rem 0.2rem;
    border-radius: 6px;
    background: var(--surface-3);
    min-height: 92px;
  }
  .black .key {
    background: var(--bg-color);
    box-shadow: inset 0 0 0 1px var(--sub-alt-color);
    min-height: 44px;
  }
  .key.empty {
    opacity: 0.45;
  }
  .name {
    font-weight: 400;
  }
  .val {
    font-size: 1.05rem;
  }
  .bar {
    width: 80%;
    height: 4px;
    background: var(--grid);
    border-radius: 2px;
    overflow: hidden;
  }
  .bar span {
    display: block;
    height: 100%;
    background: var(--accent);
    border-radius: 2px;
  }
  .n {
    font-size: 0.75rem;
    color: var(--ink-2);
    min-height: 1em;
  }
  .two {
    display: grid;
    grid-template-columns: 1fr 1.4fr;
    gap: 1rem;
  }
  @media (max-width: 900px) {
    .two {
      grid-template-columns: 1fr;
    }
  }
  .bars {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    margin-top: 0.6rem;
  }
  .row {
    display: grid;
    grid-template-columns: 2.5rem 1fr 4rem;
    grid-template-rows: auto auto;
    align-items: center;
    column-gap: 0.6rem;
  }
  .lbl {
    font-weight: 400;
  }
  .track {
    height: 10px;
    background: var(--grid);
    border-radius: 0 4px 4px 0;
    overflow: hidden;
  }
  .fill {
    display: block;
    height: 100%;
    background: var(--accent);
    border-radius: 0 4px 4px 0;
  }
  .val {
    text-align: right;
  }
  .small {
    grid-column: 2 / 4;
    font-size: 0.75rem;
  }
</style>
