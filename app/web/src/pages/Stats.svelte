<script module lang="ts">
  /** The box size whose fretboard answers show (null: the Fretboard tab's box size); kept while the app is open. */
  const shown = $state({ size: null as string | null });
</script>

<script lang="ts">
  import { untrack } from 'svelte';
  import { ai } from '../../../shared/ai';
  import { fretSteps, fretTallies } from '../../../shared/stats';
  import { account } from '../lib/account.svelte';
  import { loadAnswers } from '../lib/answers';
  import Fretboard from '../components/Fretboard.svelte';
  import FretTrendChart from '../components/FretTrendChart.svelte';
  import OverallChart from '../components/OverallChart.svelte';
  import ChordStats from '../components/ChordStats.svelte';
  import IntervalStats from '../components/IntervalStats.svelte';
  import BoxTip from '../components/BoxTip.svelte';
  import { latestBoxStats } from '../lib/fretTrend';
  import { Replay } from '../lib/replay.svelte';
  import { STATS_DRILLS, drillSettings, instrument, local, playable, setStatsDrill, synced } from '../lib/settings.svelte';
  import { setFretboard } from '../lib/fretboard.svelte';
  import { COLOR_LABEL, PAGE_LABEL, SHAPE_LABEL } from '../lib/labels';
  import { INSTRUMENTS, type InstrumentId } from '../../../shared/instruments';
  import { LESSONS } from '../../../shared/chordTree';
  import { COLOR_BY } from '../../../shared/types';
  import { boxKey, boxSize, cellKey, fretsToShow, inBox, spelledKey, type CellStats, type FretBox } from '../../../shared/fretboard';
  import type { Answer } from '../../../shared/answers';
  import type { FretStep, StatsRange, TallyBy } from '../../../shared/types';

  const RANGES: { id: StatsRange; label: string }[] = [
    { id: 'today', label: 'Today' },
    { id: '7d', label: '7 days' },
    { id: '30d', label: '30 days' },
    { id: 'all', label: 'All time' },
  ];

  let range = $state<StatsRange>('7d');

  /** Which drill's stats show. */
  let view = $derived(playable(local.statsDrill) ? local.statsDrill : 'fretboard');
  /** The Chords view's lesson. */
  let lesson = $state(0);
  let cfg = $derived(drillSettings().fretboard);
  let inst = $derived(instrument());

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
  /** The Chords view's (see ChordStats). */
  let pinnedChord = $state<string | null>(null);
  function letGo() {
    pinned = null;
    pinnedShape = null;
    pinnedChord = null;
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
    if (view !== 'fretboard' || account.checking || account.offline) return;
    let live = true;
    const i = inst;
    untrack(() => void load(i, () => live));
    return () => (live = false);
  });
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
        {#each STATS_DRILLS.filter(playable) as d}
          <button class:sel={view === d} aria-pressed={view === d} onclick={() => setStatsDrill(d)}>{PAGE_LABEL[d]}</button>
        {/each}
      </span>
      {#if view !== 'chords'}
        <span class="seg" role="group" aria-label="Time range">
          {#each RANGES as r}
            <button class:sel={range === r.id} aria-pressed={range === r.id} onclick={() => (range = r.id)}>{r.label}</button>
          {/each}
        </span>
      {/if}
    </span>
    {#if view === 'chords'}
      <span class="seg lessons" role="group" aria-label={ai('Lesson')}>
        {#each LESSONS as name, i}
          <button class:sel={lesson === i} aria-pressed={lesson === i} onclick={() => (lesson = i)}>{name}</button>
        {/each}
      </span>
    {:else}
      <span class="filters">
        <span class="seg" role="group" aria-label="Color the heatmap by">
          {#each COLOR_BY as c}
            <button class:sel={cfg.colorBy === c} aria-pressed={cfg.colorBy === c} onclick={() => setFretboard({ colorBy: c })}
              >{COLOR_LABEL[c]}</button
            >
          {/each}
        </span>
        {#if view === 'fretboard'}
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

  {#if view === 'fretboard'}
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
  {:else if view === 'chords'}
    <ChordStats {lesson} bind:pinned={pinnedChord} />
  {:else}
    <IntervalStats {range} {by} colorBy={cfg.colorBy} split={cfg.splitSpellings ?? false} bind:pinned={pinnedShape} />
  {/if}
</div>

<style>
  .lessons {
    flex-wrap: wrap;
    justify-content: center;
  }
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
  h2 {
    margin-bottom: 0.3rem;
  }
</style>
