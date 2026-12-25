<script lang="ts">
  // The Stats page's Intervals view: every shape's stats around the root, and
  // one shape's trend. On opening (and on changing the range or instrument) the
  // map runs quickly through the range, day by day or session by session, up to now.
  import { ai } from '../../../shared/ai';
  import { ALL_SHAPES, shapeKey } from '../../../shared/intervals';
  import { shapeStepsFromRecords } from '../../../shared/stats';
  import type { ColorBy, ShapeStep, ShapeStepsResponse, StatsRange, TallyBy } from '../../../shared/types';
  import { account } from '../lib/account.svelte';
  import { api } from '../lib/api';
  import { acc, heatValue, npm } from '../lib/heat';
  import { PAGE_LABEL } from '../lib/labels';
  import { instrument } from '../lib/settings.svelte';
  import { flush, guestAttempts } from '../lib/sync';
  import HeatLegend from './HeatLegend.svelte';
  import ShapeMap from './ShapeMap.svelte';
  import ShapeTrend from './ShapeTrend.svelte';

  let { range, by, colorBy }: { range: StatsRange; by: TallyBy; colorBy: ColorBy } = $props();

  const LEGEND: Record<ColorBy, string> = {
    speed: ai('Notes per minute (last 30 per shape)'),
    accuracy: ai('Accuracy (last 30 per shape)'),
  };
  /** The run through the range: this long per day or session, and at most this long in all. */
  const STEP_MS = 220;
  const REPLAY_MS = 1800;

  let steps = $state.raw<ShapeStep[]>([]);
  let error = $state('');

  const bucketOf = (s: ShapeStep) => s.session ?? s.day;
  /** Each day or session with answers, oldest first, and its place in that order. */
  let buckets = $derived([...new Set(steps.map(bucketOf))]);
  let order = $derived(new Map(buckets.map((b, i) => [b, i])));
  let last = $derived(buckets.length - 1);
  /** Each shape's steps, oldest first. */
  let byShape = $derived.by(() => {
    const m = new Map<string, { i: number; step: ShapeStep }[]>();
    for (const step of steps) {
      const key = shapeKey(step.strings, step.frets);
      const list = m.get(key) ?? [];
      list.push({ i: order.get(bucketOf(step))!, step });
      m.set(key, list);
    }
    return m;
  });

  /** How far the map has got: a place in `buckets`. */
  let at = $state(0);
  let replaying = $state(false);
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

  let frame = 0;
  function replay() {
    cancelAnimationFrame(frame);
    replaying = last > 0 && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    at = replaying ? 0 : last;
    if (!replaying) return;
    const ms = Math.min(REPLAY_MS, STEP_MS * buckets.length);
    let start: number | undefined;
    const tick = (now: number) => {
      start ??= now;
      const p = (now - start) / ms;
      at = Math.min(last, Math.floor(p * buckets.length));
      if (p < 1) frame = requestAnimationFrame(tick);
      else replaying = false;
    };
    frame = requestAnimationFrame(tick);
  }
  $effect(() => () => cancelAnimationFrame(frame));

  async function load(who: string | null, inst: ReturnType<typeof instrument>, r: StatsRange, b: TallyBy, current: () => boolean) {
    const tz = new Date().getTimezoneOffset();
    error = '';
    try {
      let got: ShapeStep[];
      if (who) {
        await flush(); // include this session's answers
        got = (await api<ShapeStepsResponse>('GET', `/api/intervals/steps?instrument=${inst}&range=${r}&by=${b}&tz=${tz}`)).steps;
      } else got = shapeStepsFromRecords(guestAttempts(), inst, b, r, tz);
      if (!current()) return;
      steps = got;
      replay();
    } catch (e) {
      if (current()) error = (e as Error).message;
    }
  }
  $effect(() => {
    if (account.checking) return;
    let live = true;
    void load(account.user, instrument(), range, by, () => live);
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
    const shape = ALL_SHAPES.find((s) => shapeKey(s.strings, s.frets) === key);
    return key && shape ? { ...shape, now: shown.get(key), points: byShape.get(key)! } : null;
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
    <ShapeMap stats={shown} {colorBy} {selected} onSelect={(key) => byShape.has(key) && (picked = key)} onHover={(key) => (hovered = key)} />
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
        {#if replaying && day}<span class="day num" aria-hidden="true">{day.split('-').slice(1).map(Number).join('/')}</span>{/if}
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
