<script lang="ts">
  // The Stats page's Intervals view: every shape's stats around the root, and
  // one shape's trend. On opening (and on changing the range or instrument) the
  // map runs quickly through the range, day by day or session by session, up to now.
  // With `split` on, a shape asked as several intervals (#4, b5 and #11) has stats for each.
  import { ai } from '../../../shared/ai';
  import { ALL_SHAPES, DRILL_INTERVALS, askKey, shapeKey } from '../../../shared/intervals';
  import { shapeStepsFromRecords } from '../../../shared/stats';
  import type { ColorBy, ShapeStep, ShapeStepsResponse, StatsRange, TallyBy } from '../../../shared/types';
  import { account } from '../lib/account.svelte';
  import { api } from '../lib/api';
  import { acc, heatValue, npm } from '../lib/heat';
  import { PAGE_LABEL } from '../lib/labels';
  import { instrument } from '../lib/settings.svelte';
  import { flush, guestAttempts } from '../lib/sync';
  import { Replay } from '../lib/replay.svelte';
  import HeatLegend from './HeatLegend.svelte';
  import ShapeMap from './ShapeMap.svelte';
  import ShapeTrend from './ShapeTrend.svelte';

  let { range, by, colorBy, split }: { range: StatsRange; by: TallyBy; colorBy: ColorBy; split: boolean } = $props();

  const LEGEND: Record<ColorBy, string> = {
    speed: ai('Notes per minute (last 30 per shape)'),
    accuracy: ai('Accuracy (last 30 per shape)'),
  };

  let steps = $state.raw<ShapeStep[]>([]);
  let error = $state('');

  const bucketOf = (s: ShapeStep) => s.session ?? s.day;
  /** Each day or session with answers, oldest first, and its place in that order. */
  let buckets = $derived([...new Set(steps.map(bucketOf))]);
  let order = $derived(new Map(buckets.map((b, i) => [b, i])));
  let last = $derived(buckets.length - 1);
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

  /** How far the map has got: a place in `buckets`. */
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

  async function load(who: string | null, inst: ReturnType<typeof instrument>, apart: boolean, r: StatsRange, b: TallyBy, current: () => boolean) {
    const tz = new Date().getTimezoneOffset();
    error = '';
    try {
      let got: ShapeStep[];
      if (who) {
        await flush(); // include this session's answers
        const q = `instrument=${inst}&range=${r}&by=${b}&tz=${tz}${apart ? '&names=1' : ''}`;
        got = (await api<ShapeStepsResponse>('GET', `/api/intervals/steps?${q}`)).steps;
      } else got = shapeStepsFromRecords(guestAttempts(), inst, apart, b, r, tz);
      if (!current()) return;
      steps = got;
      replay.start(buckets.length);
    } catch (e) {
      if (current()) error = (e as Error).message;
    }
  }
  $effect(() => {
    if (account.checking) return;
    let live = true;
    void load(account.user, instrument(), split, range, by, () => live);
    return () => (live = false);
  });

  let picked = $state<string | null>(null);
  let hovered = $state<string | null>(null);
  /** The shape clicked, or else the one played most. */
  let selected = $derived.by(() => {
    if (picked && byShape.has(picked)) return picked;
    const total = (key: string) => byShape.get(key)!.at(-1)!.step.total;
    return [...byShape.keys()].reduce<string | null>((a, k) => (a && total(a) >= total(k) ? a : k), null);
  });
  let detail = $derived.by(() => {
    const key = hovered && byShape.has(hovered) ? hovered : selected;
    if (!key) return null;
    const points = byShape.get(key)!;
    const { strings, frets, name } = points[0].step;
    const shape = ALL_SHAPES.find((s) => s.strings === strings && s.frets === frets);
    return shape ? { ...shape, name: name ?? shape.name, now: shown.get(key), points } : null;
  });
  const place = (i: number) => (last ? i / last : 0.5);
  /** The days the chart's ends are labeled with. */
  let ends = $derived.by(() => {
    const days = [steps[0]?.day, steps.at(-1)?.day].filter((d) => d !== undefined);
    return last > 0 ? days : days.slice(0, 1);
  });
  /** The speed axis: up to the fastest any shape has been, rounded up to a multiple of 20. */
  let top = $derived(
    colorBy === 'accuracy' ? 100 : 20 * Math.max(2, Math.ceil(Math.max(0, ...steps.map((s) => heatValue(s, 'speed') ?? 0)) / 20)),
  );
</script>

<section class="panel intervals" aria-label={PAGE_LABEL.intervals}>
  <div class="map">
    <ShapeMap stats={shown} {names} {colorBy} {selected} onSelect={(key) => byShape.has(key) && (picked = key)} onHover={(key) => (hovered = key)} />
    <HeatLegend title={LEGEND[colorBy]} {colorBy} />
  </div>
  {#if detail}
    <div class="detail">
      <div class="head">
        <span class="name">{detail.name}</span>
        <svg viewBox="0 0 60 34" aria-hidden="true">
          {#each [-2, -1, 0, 1, 2] as s}<line x1="0" x2="60" y1={17 + 6 * s} y2={17 + 6 * s} class="string" />{/each}
          <line x1="30" y1="17" x2={30 + 6 * detail.frets} y2={17 - 6 * detail.strings} class="reach" />
          <circle cx="30" cy="17" r="3.6" class="root" />
          <circle cx={30 + 6 * detail.frets} cy={17 - 6 * detail.strings} r="3.6" class="answer" />
        </svg>
        {#if replay.running && day}<span class="day num" aria-hidden="true">{day.split('-').slice(1).map(Number).join('/')}</span>{/if}
      </div>
      <div class="tiles num">
        <div class="tile"><span class="v">{detail.now ? npm(detail.now.meanMs) : '–'}</span><span class="k">{ai('notes/min')}</span></div>
        <div class="tile"><span class="v">{detail.now ? acc(detail.now.errorRate) : '–'}</span><span class="k">{ai('accuracy')}</span></div>
        <div class="tile"><span class="v">{detail.now?.total ?? 0}</span><span class="k">{ai('tries')}</span></div>
      </div>
      <ShapeTrend points={detail.points.map(({ i, step }) => ({ x: place(i), step }))} upTo={place(at)} {ends} {colorBy} {top} />
    </div>
  {/if}
</section>
{#if error}<p class="error" role="alert">{error}</p>{/if}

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
    max-width: 62rem;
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
  }
  .name {
    font-size: 2.6rem;
    line-height: 1;
    font-weight: 700;
  }
  .head svg {
    width: 6rem;
  }
  .string {
    stroke: color-mix(in oklab, var(--faint-color) 50%, var(--bg-color));
    stroke-width: 0.8;
  }
  .reach {
    stroke: var(--sub-color);
    stroke-width: 1.4;
  }
  .root {
    fill: var(--bg-color);
    stroke: var(--text-color);
    stroke-width: 1.6;
  }
  .answer {
    fill: var(--main-color);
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
  .tile {
    min-width: 0;
  }
  .tile .k {
    font-size: 0.85rem;
  }
</style>
