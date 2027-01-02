<script lang="ts">
  // The Stats page's Intervals view: every shape's stats around the root, the
  // shape hovered or selected beside them, and under them every shape's speed over
  // time. Shapes are hovered and selected as the Fretboard view's boxes are, on the
  // map and in the chart. On opening (and on changing the range or instrument) the
  // map runs quickly through the range, day by day or session by session, up to now.
  // With `split` on, a shape asked as several intervals (#4, b5 and #11) has stats for each.
  import { untrack } from 'svelte';
  import { ai } from '../../../shared/ai';
  import { ALL_SHAPES, DRILL_INTERVALS, askKey, shapeKey } from '../../../shared/intervals';
  import { shapeSteps } from '../../../shared/stats';
  import type { Answer } from '../../../shared/answers';
  import type { ColorBy, ShapeStep, StatsRange, TallyBy } from '../../../shared/types';
  import { asShown } from '../../../shared/theory';
  import { account } from '../lib/account.svelte';
  import { loadAnswers } from '../lib/answers';
  import { acc, npm } from '../lib/heat';
  import { bucketOf, tallyWhen } from '../lib/fretTrend';
  import { PAGE_LABEL } from '../lib/labels';
  import { instrument } from '../lib/settings.svelte';
  import { Replay } from '../lib/replay.svelte';
  import { trendSlots } from '../lib/trendPlot';
  import HeatLegend from './HeatLegend.svelte';
  import ShapeGlyph from './ShapeGlyph.svelte';
  import ShapeMap from './ShapeMap.svelte';
  import TrendLines from './TrendLines.svelte';

  let {
    range,
    by,
    colorBy,
    split,
    pinned = $bindable(null),
  }: {
    range: StatsRange;
    by: TallyBy;
    colorBy: ColorBy;
    split: boolean;
    /** The shape selected, on the map or in the chart (its key in `byShape`). The page lets it go on a click elsewhere. */
    pinned?: string | null;
  } = $props();

  const LEGEND: Record<ColorBy, string> = {
    speed: ai('Notes per minute (last 30 per shape)'),
    accuracy: ai('Accuracy (last 30 per shape)'),
  };

  /** Every intervals answer on this instrument: all the view's stats come from these. */
  let answers = $state.raw<Answer[]>([]);
  let inst = $derived(instrument());
  let steps = $derived(shapeSteps(answers, inst, split, by, range, new Date().getTimezoneOffset()));
  let error = $state('');

  /** Each day or session with answers, oldest first, and its place in that order. */
  let slots = $derived(trendSlots(steps));
  let order = $derived(new Map(slots.map((s, i) => [s.key, i])));
  const keyOf = (s: ShapeStep) => (s.name ? askKey(s.name, [s.strings, s.frets]) : shapeKey(s.strings, s.frets));
  /** Each shape's steps (each of its names', when split), oldest first. */
  let byShape = $derived.by(() => {
    const m = new Map<string, { i: number; step: ShapeStep }[]>();
    for (const step of steps) {
      const key = keyOf(step);
      const list = m.get(key) ?? [];
      list.push({ i: order.get(bucketOf(step))!, step });
      m.set(key, list);
    }
    return m;
  });

  /** When split, the intervals each shape was asked as in the range, by shapeKey. */
  let names = $derived.by(() => {
    const m = new Map<string, string[]>();
    for (const [{ step }] of byShape.values()) {
      if (!step.name) continue;
      const key = shapeKey(step.strings, step.frets);
      m.set(key, [...(m.get(key) ?? []), step.name]);
    }
    for (const list of m.values()) list.sort((a, b) => DRILL_INTERVALS.indexOf(a) - DRILL_INTERVALS.indexOf(b));
    return m;
  });

  /** How far the map has got: a place in `slots`. */
  const replay = new Replay();
  $effect(() => () => replay.stop());
  let at = $derived(replay.at);
  let shown = $derived(
    new Map(
      [...byShape].flatMap(([key, list]) => {
        const now = list.filter((x) => x.i <= at).at(-1);
        return now ? [[key, now.step] as const] : [];
      }),
    ),
  );
  /** The day being shown, for the run through. */
  let day = $derived(steps.filter((s) => order.get(bucketOf(s))! <= at).at(-1)?.day);

  async function load(i: typeof inst, current: () => boolean) {
    error = '';
    try {
      const got = await loadAnswers('intervals', i);
      if (current()) answers = got;
    } catch (e) {
      if (current()) error = (e as Error).message;
    }
  }
  $effect(() => {
    void account.user;
    if (account.checking || account.offline) return;
    let live = true;
    const i = inst;
    untrack(() => void load(i, () => live));
    return () => (live = false);
  });
  $effect(() => {
    void steps;
    untrack(() => replay.start(slots.length));
  });

  /** The shape under the pointer on the map, and the one whose line is under it in the chart. */
  let hovered = $state<string | null>(null);
  let chartHover = $state<string | null>(null);
  /** As on the Fretboard: the selected shape until it is let go, or else the hovered one. */
  let shownKey = $derived(pinned ?? hovered ?? chartHover);
  let detail = $derived.by(() => {
    if (!shownKey) return null;
    const [at, asked] = shownKey.split('/').reverse();
    const shape = ALL_SHAPES.find((s) => shapeKey(s.strings, s.frets) === at);
    return shape ? { ...shape, name: asShown(asked ?? shape.name), now: shown.get(shownKey) } : null;
  });
  const pick = {
    onHover: (key: string | null) => (hovered = key),
    /** Keep the played shape clicked; clicking it again, or away from every played shape, lets it go. */
    onClick: (key: string | null) => (pinned = key && key !== pinned && byShape.has(key) ? key : null),
  };

  /** Tries a shape needs before its line starts: an average over fewer jumps about. */
  const LINE_TRIES = 10;

  /** A line per shape, as the Fretboard's chart has one per box: always speed, whatever the map is colored by, and averaged over tries from before the range too. */
  let lines = $derived(
    [...byShape].flatMap(([key, list]) => {
      const { strings, frets, name } = list[0].step;
      const points = list.flatMap(({ i, step }, k) => {
        if (step.running.n < LINE_TRIES || !step.running.meanMs) return [];
        const v = 60_000 / step.running.meanMs;
        return [{ t: i, v, lo: v, hi: v, step, tries: step.total - (list[k - 1]?.step.total ?? 0) }];
      });
      const label = name ?? ALL_SHAPES.find((s) => s.strings === strings && s.frets === frets)?.name;
      return points.length && label ? [{ key, strings, frets, name: asShown(label), points, squares: [] }] : [];
    }),
  );
</script>

<section class="panel intervals" aria-label={PAGE_LABEL.intervals}>
  <div class="map">
    <ShapeMap stats={shown} {names} {colorBy} selected={shownKey} kept={pinned != null} {...pick} />
    <HeatLegend title={LEGEND[colorBy]} {colorBy} />
  </div>
  <div class="detail">
    <div class="head">
      {#if detail}
        <span class="name">{detail.name}</span>
        <ShapeGlyph strings={detail.strings} frets={detail.frets} />
      {/if}
      {#if replay.running && day}<span class="day num" aria-hidden="true">{day.split('-').slice(1).map(Number).join('/')}</span>{/if}
    </div>
    <!-- With no shape to show, its place is kept, so nothing moves when there is one. -->
    <div class="tiles num" class:blank={!detail}>
      <div class="tile"><span class="v">{detail?.now ? npm(detail.now.meanMs) : '–'}</span><span class="k">{ai('notes/min')}</span></div>
      <div class="tile"><span class="v">{detail?.now ? acc(detail.now.errorRate) : '–'}</span><span class="k">{ai('accuracy')}</span></div>
      <div class="tile"><span class="v">{detail?.now?.total ?? 0}</span><span class="k">{ai('tries')}</span></div>
    </div>
  </div>
</section>
{#if lines.length}
  <section class="panel">
    <TrendLines
      {lines}
      {slots}
      dots={by === 'session'}
      label={by === 'session' ? ai('Notes per minute per shape, per session') : ai('Notes per minute per shape, per day')}
      hovered={pinned ? null : hovered}
      selected={pinned}
      onSelect={(l) => (pinned = l?.key ?? null)}
      onHover={(l) => (chartHover = l?.key ?? null)}
    >
      {#snippet tip(line, point)}
        <strong>{line.name}</strong>
        <span class="glyph"><ShapeGlyph strings={line.strings} frets={line.frets} /></span>
        <span class="num">{ai(`${Math.round(point.v)} notes/min`)}</span>
        <span class="num">{ai(`${point.tries} ${point.tries === 1 ? 'try' : 'tries'}`)}</span>
        <span class="muted num">{tallyWhen(point.step, by === 'session')}</span>
      {/snippet}
    </TrendLines>
  </section>
{/if}
{#if error && !account.offline}<p class="error" role="alert">{error}</p>{/if}

<style>
  .intervals {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: flex-start;
    gap: 2rem 3rem;
  }
  .map {
    flex: 999 1 34rem;
    min-width: 0;
    max-width: 53rem;
  }
  .detail {
    flex: 1 1 18rem;
    min-width: 0;
    max-width: 24rem;
    display: flex;
    flex-direction: column;
    gap: 1.2rem;
  }
  .head {
    display: flex;
    align-items: center;
    gap: 1.2rem;
    min-height: 3.4rem;
  }
  .name {
    font-size: 2.6rem;
    line-height: 1;
    font-weight: 700;
  }
  .head :global(svg) {
    width: 6rem;
  }
  .glyph {
    align-self: center;
    display: flex;
  }
  .glyph :global(svg) {
    width: 2.2rem;
  }
  .day {
    margin-left: auto;
    color: var(--sub-color);
  }
  .tiles {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 0.75rem;
  }
  .blank {
    visibility: hidden;
  }
  .tile {
    min-width: 0;
  }
  .tile .k {
    font-size: 0.85rem;
  }
</style>
