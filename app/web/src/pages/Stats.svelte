<script module lang="ts">
  /**
   * Which drill's stats, and the box size whose fretboard answers show (null:
   * the Fretboard tab's box size); kept while the app is open.
   */
  const shown = $state({ view: 'fretboard' as 'fretboard' | 'intervals' | 'chords', size: null as string | null });
</script>

<script lang="ts">
  import { untrack } from 'svelte';
  import { ai } from '../../../shared/ai';
  import { api } from '../lib/api';
  import { flush, guestAttempts } from '../lib/sync';
  import { fretSteps, fretTallies, statsFromRecords } from '../../../shared/stats';
  import { account } from '../lib/account.svelte';
  import { loadAnswers } from '../lib/answers';
  import TrendChart from '../components/TrendChart.svelte';
  import Fretboard from '../components/Fretboard.svelte';
  import FretTrendChart from '../components/FretTrendChart.svelte';
  import OverallChart from '../components/OverallChart.svelte';
  import IntervalStats from '../components/IntervalStats.svelte';
  import BoxTip from '../components/BoxTip.svelte';
  import { latestBoxStats } from '../lib/fretTrend';
  import { Replay } from '../lib/replay.svelte';
  import { drillSettings, instrument, synced } from '../lib/settings.svelte';
  import { setFretboard } from '../lib/fretboard.svelte';
  import { COLOR_LABEL, PAGE_LABEL, SHAPE_LABEL } from '../lib/labels';
  import { INSTRUMENTS, type InstrumentId } from '../../../shared/instruments';
  import { COLOR_BY } from '../../../shared/types';
  import { boxKey, boxSize, cellKey, fretsToShow, inBox, spelledKey, type CellStats, type FretBox } from '../../../shared/fretboard';
  import type { Answer } from '../../../shared/answers';
  import type {
    FretStep,
    StatsGroup,
    StatsRange,
    StatsResponse,
    TallyBy,
  } from '../../../shared/types';

  const RANGES: { id: StatsRange; label: string }[] = [
    { id: 'today', label: 'Today' },
    { id: '7d', label: '7 days' },
    { id: '30d', label: '30 days' },
    { id: 'all', label: 'All time' },
  ];

  // Piano-style layout: naturals, and black-key columns holding the sharp and the flat.
  const KEYS: string[][] = [
    ['C'], ['C#', 'Db'], ['D'], ['D#', 'Eb'], ['E'], ['F'], ['F#', 'Gb'], ['G'], ['G#', 'Ab'], ['A'], ['A#', 'Bb'], ['B'],
  ];

  let range = $state<StatsRange>('7d');
  let data = $state<StatsResponse | null>(null);
  let error = $state('');
  let loading = $state(false);

  async function loadChords() {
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

  const VIEWS = [
    { id: 'fretboard', label: PAGE_LABEL.fretboard },
    { id: 'intervals', label: PAGE_LABEL.intervals },
    { id: 'chords', label: PAGE_LABEL['chord-tones'] },
  ] as const;

  let cfg = $derived(drillSettings().fretboard);
  let inst = $derived(instrument());

  $effect(() => {
    void range;
    void account.user;
    void instrument();
    if (shown.view === 'chords' && !account.checking && !account.offline) void loadChords();
  });

  /** Every fretboard answer on this instrument: all the view's stats come from these. Null while loading. */
  let answers = $state.raw<Answer[] | null>(null);
  let answersError = $state('');
  const tz = new Date().getTimezoneOffset();
  /** A point per session for a day or a week, per day for longer. */
  let by = $derived<TallyBy>(range === 'today' || range === '7d' ? 'session' : 'day');
  let trend = $derived(fretTallies(answers ?? [], inst, by, range, tz));
  /** The preset box shapes, by size (All's is the instrument's). */
  let presets = $derived([
    { size: '12x1', label: SHAPE_LABEL['12x1'] },
    { size: '4x3', label: SHAPE_LABEL['4x3'] },
    { size: `12x${INSTRUMENTS[inst].tuning.length}`, label: SHAPE_LABEL.all },
  ]);
  const isPreset = (sz: string) => presets.some((p) => p.size === sz);
  let customOn = $derived(synced.settings.customBoxes ?? false);
  let size = $derived.by(() => {
    const sz = shown.size ?? boxSize(cfg.box);
    return customOn || isPreset(sz) ? sz : boxSize(cfg.box);
  });
  let isCustom = $derived(!isPreset(size));
  /** Every other box size ever played, smallest first. */
  let customSizes = $derived.by(() => {
    const all = new Set((answers ?? []).flatMap((a) => (a.box ? [boxSize(a.box)] : [])));
    const dims = (s: string) => s.split('x').map(Number);
    return [...all]
      .filter((s) => !isPreset(s))
      .sort((a, b) => {
        const [af, as] = dims(a);
        const [bf, bs] = dims(b);
        return af * as - bf * bs || af - bf;
      });
  });
  let sizedTallies = $derived(trend.tallies.filter((d) => d.size === size));
  let sizedBefore = $derived(trend.before.filter((d) => d.size === size));

  // The board, on opening (and on changing the range, box shape or instrument),
  // runs through the range up to now, as the Intervals view does.
  /** Each square at the end of each day or session, under each name it was asked as too. Null while loading. */
  let steps = $derived(answers && fretSteps(answers, inst, size, true, by, range, tz));
  const stepBucket = (s: FretStep) => s.session ?? s.day;
  /** Each day or session with answers, oldest first, as its place in that order. */
  let stepOrder = $derived(new Map([...new Set((steps ?? []).map(stepBucket))].map((b, i) => [b, i])));
  const replay = new Replay();
  $effect(() => () => replay.stop());
  let stepsShown = $derived((steps ?? []).filter((s) => stepOrder.get(stepBucket(s))! <= replay.at));
  /** Every square as steps left it, and each of its names. */
  function squares(list: FretStep[]) {
    const cells: Record<string, CellStats> = {};
    const spelled: Record<string, CellStats> = {};
    // Oldest first, so each square is left as it stood last.
    for (const s of list) {
      if (s.name == null) cells[cellKey(s.string, s.fret)] = s;
      else spelled[spelledKey(s.string, s.fret, s.name)] = s;
    }
    return { cells, spelled };
  }
  let board = $derived(squares(stepsShown));
  let replayDay = $derived(replay.running ? stepsShown.at(-1)?.day.split('-').slice(1).map(Number).join('/') : undefined);

  $effect(() => {
    void steps;
    untrack(() => {
      replay.stop();
      if (steps) replay.start(stepOrder.size);
    });
  });

  let boardFrets = $derived(fretsToShow(squares(steps ?? []).cells));
  /** Every box of the shown size played in the range: a line each in the chart. */
  let playedBoxes = $derived([...new Map(sizedTallies.flatMap((d) => (d.box ? [[boxKey(d.box), d.box]] : []))).values()]);

  /** The square under the pointer on the board, and the box selected (clicked here or in the chart). */
  let hoverCell = $state<{ string: number; fret: number } | null>(null);
  let pinned = $state<FretBox | null>(null);
  /** The Intervals view's selected shape (see IntervalStats). */
  let pinnedShape = $state<string | null>(null);
  function letGo() {
    pinned = null;
    pinnedShape = null;
  }
  $effect(() => {
    void size;
    void range;
    void inst;
    letGo();
  });

  /** The played box holding a square whose middle is nearest (null: none holds it). */
  function playedBoxAt(c: { string: number; fret: number }): FretBox | null {
    const mid = (b: FretBox) => ((b.loString + b.hiString) / 2 - c.string) ** 2 + ((b.loFret + b.hiFret) / 2 - c.fret) ** 2;
    return playedBoxes.filter((b) => inBox(b, c.string, c.fret)).sort((a, b) => mid(a) - mid(b))[0] ?? null;
  }
  /** The box for a square: the played box holding it (see playedBoxAt), or else a box of the shown size around it. */
  function boxAt(c: { string: number; fret: number }): FretBox {
    const played = playedBoxAt(c);
    if (played) return played;
    const [w, h] = size.split('x').map(Number);
    const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(lo, hi), Math.max(lo, v));
    const loFret = clamp(c.fret - Math.floor((w - 1) / 2), 0, boardFrets - w + 1);
    const loString = clamp(c.string - Math.floor((h - 1) / 2), 1, INSTRUMENTS[inst].tuning.length - h + 1);
    return { loString, hiString: loString + h - 1, loFret, hiFret: loFret + w - 1 };
  }
  /** The box of the chart line under the pointer, and the selected box's square whose line is under it. */
  let chartHover = $state<FretBox | null>(null);
  let chartSquare = $state<{ string: number; fret: number } | null>(null);
  let shownBox = $derived(pinned ?? (hoverCell ? boxAt(hoverCell) : chartHover));
  /** The shown box's newest point, as the chart's tooltip shows it for the box (but by the board's color). */
  let shownStats = $derived(shownBox ? latestBoxStats(sizedTallies, sizedBefore, shownBox, cfg.colorBy, by === 'session') : null);
  const pick = {
    onHover: (c: { string: number; fret: number } | null) => (hoverCell = c),
    /** Keep the played box clicked; clicking inside it again, or away from every played box, lets it go. */
    onClick: (c: { string: number; fret: number } | null) =>
      (pinned = !c || (pinned && inBox(pinned, c.string, c.fret)) ? null : playedBoxAt(c)),
    /** A box is kept: drawn solid, and it can be dragged around the board. */
    get kept() {
      return pinned != null;
    },
  };

  /** Show a box size; the custom list closes (it stays open while a button in it has focus). */
  function pickSize(sz: string, e: MouseEvent) {
    shown.size = sz;
    (e.currentTarget as HTMLElement).blur();
  }

  async function load(inst: InstrumentId, current: () => boolean) {
    answers = null;
    answersError = '';
    try {
      const got = await loadAnswers('fretboard', inst);
      if (current()) answers = got;
    } catch (e) {
      if (current()) answersError = (e as Error).message;
    }
  }

  $effect(() => {
    void account.user;
    if (shown.view !== 'fretboard' || account.checking || account.offline) return;
    let live = true;
    const i = inst;
    untrack(() => void load(i, () => live));
    return () => (live = false);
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

<svelte:window
  onkeydown={(e) => e.key === 'Escape' && letGo()}
  onclick={(e) => {
    // A click anywhere else on the page lets the box or shape go: the board and chart
    // handle their own clicks, and controls keep it. The path is the one taken
    // when clicked: selecting a line in the chart can take the clicked element
    // off the page before this runs.
    const keep = '[data-picks], button, a, input, select, label, [role="button"]';
    if (!e.composedPath().some((el) => el instanceof Element && el.matches(keep))) letGo();
  }}
/>

{#snippet boxTip()}
  {#if shownBox}<BoxTip box={shownBox} stats={shownStats} colorBy={cfg.colorBy} />{/if}
{/snippet}

<div class="stats">
  {#if !account.user && !account.checking}
    <div class="panel guest">
      <span>
        <strong>Guest Mode:</strong>
        <span class="muted"
          >Stats shown do not persist. Sign in to save history.</span
        >
      </span>
      <a class="button primary" href="#/login">Sign in</a>
    </div>
  {/if}
  <div class="pickers">
    <span class="filters">
      <span class="seg" role="group" aria-label="Stats for">
        {#each VIEWS as v}
          <button class:sel={shown.view === v.id} aria-pressed={shown.view === v.id} onclick={() => (shown.view = v.id)}
            >{v.label}</button
          >
        {/each}
      </span>
      <span class="seg" role="group" aria-label="Time range">
        {#each RANGES as r}
          <button class:sel={range === r.id} aria-pressed={range === r.id} onclick={() => (range = r.id)}>{r.label}</button>
        {/each}
      </span>
    </span>
    {#if shown.view === 'chords'}
      {#if loading || (error && !account.offline)}
        <span class="filters">
          {#if loading}<span class="muted">Loading…</span>{/if}
          {#if error && !account.offline}<span class="error">{error}</span>{/if}
        </span>
      {/if}
    {:else}
      <span class="filters">
        <span class="seg" role="group" aria-label="Color the heatmap by">
          {#each COLOR_BY as c}
            <button class:sel={cfg.colorBy === c} aria-pressed={cfg.colorBy === c} onclick={() => setFretboard({ colorBy: c })}
              >{COLOR_LABEL[c]}</button
            >
          {/each}
        </span>
        {#if shown.view === 'fretboard'}
          <span class="seg" role="group" aria-label="Box shape">
            {#each presets as p}
              <button class:sel={size === p.size} aria-pressed={size === p.size} onclick={() => (shown.size = p.size)}>{p.label}</button>
            {/each}
            {#if customOn}
            <span class="custom" title={customSizes.length ? undefined : 'No custom shapes played yet'}>
              <button
                class:sel={isCustom}
                aria-pressed={isCustom}
                disabled={!customSizes.length}
                onclick={(e) => pickSize(isCustom ? size : customSizes[0], e)}>{isCustom ? size : SHAPE_LABEL.custom}</button
              >
              {#if customSizes.length}
                <span class="menu" role="group" aria-label="Custom shapes played">
                  {#each customSizes as sz}
                    <button class:sel={size === sz} aria-pressed={size === sz} onclick={(e) => pickSize(sz, e)}>{sz}</button>
                  {/each}
                </span>
              {/if}
            </span>
            {/if}
          </span>
        {/if}
      </span>
    {/if}
  </div>

  {#if shown.view === 'fretboard'}
    <section class="panel board" aria-label={PAGE_LABEL.fretboard}>
      {#if replayDay}<span class="day num" aria-hidden="true">{replayDay}</span>{/if}
      <Fretboard
        tuning={INSTRUMENTS[inst].tuning}
        cells={board.cells}
        spelled={board.spelled}
        split={cfg.splitSpellings ?? false}
        colorBy={cfg.colorBy}
        showNames={cfg.showNames}
        spelling="all"
        frets={boardFrets}
        box={shownBox}
        {pick}
        onBoxChange={(b) => (pinned = b)}
        resizable={false}
        mark={pinned ? chartSquare : null}
        {boxTip}
        boxHovered={!pinned && !hoverCell && !!chartHover}
      />
    </section>
    {#if sizedTallies.length || (answersError && !account.offline)}
      <section class="panel">
        <FretTrendChart
          tallies={sizedTallies}
          before={sizedBefore}
          {by}
          tuning={INSTRUMENTS[inst].tuning}
          hovered={!pinned && hoverCell ? boxKey(boxAt(hoverCell)) : null}
          hoveredSquare={pinned ? hoverCell : null}
          selected={pinned ? boxKey(pinned) : null}
          onSelect={(b) => (pinned = b)}
          onHover={(b) => (chartHover = b)}
          onHoverSquare={(c) => (chartSquare = c)}
        />
        {#if answersError && !account.offline}<p class="error" role="alert">{answersError}</p>{/if}
      </section>
    {/if}
    {#if sizedTallies.length}
      <section class="panel">
        <h2>{ai('Overall')}</h2>
        <OverallChart tallies={sizedTallies} before={sizedBefore} {by} />
      </section>
    {/if}
  {:else if shown.view === 'intervals'}
    <IntervalStats {range} {by} colorBy={cfg.colorBy} split={cfg.splitSpellings ?? false} bind:pinned={pinnedShape} />
  {:else if data}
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
  .pickers {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.8rem;
  }
  .filters {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 0.8rem;
    align-items: center;
  }
  /* Custom, and on hover the custom sizes ever played. */
  .custom {
    position: relative;
    display: inline-flex;
  }
  .menu {
    display: none;
    position: absolute;
    top: 100%;
    left: 50%;
    transform: translateX(-50%);
    z-index: 10;
    flex-direction: column;
    max-height: 16rem;
    overflow-y: auto;
    padding: 0.2rem 0;
    background: var(--sub-alt-color);
    border-radius: var(--roundness);
    box-shadow: 0 4px 16px color-mix(in srgb, var(--bg-color) 60%, transparent);
  }
  .custom:hover .menu,
  .custom:focus-within .menu {
    display: flex;
  }
  .menu button {
    padding: 0.4em 1em;
  }
  .board {
    position: relative;
  }
  .day {
    position: absolute;
    top: 0;
    right: 0;
    color: var(--sub-color);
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
