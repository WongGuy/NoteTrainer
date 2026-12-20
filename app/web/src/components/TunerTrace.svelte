<script lang="ts" module>
  /** One tuner reading: cents off the nearest note, before and after the dial's smoothing. */
  export type TraceSample = { t: number; note: number; raw: number; smooth: number };
  export const TRACE_SECONDS = 3;
  /** Within this many cents counts as in tune. */
  export const IN_TUNE_CENTS = 5;
</script>

<script lang="ts">
  import { ai } from '../../../shared/ai';
  import { onMount } from 'svelte';

  let { samples }: { samples: TraceSample[] } = $props();

  const H = 180;
  const PAD_L = 34;
  const PAD_R = 6;
  const PAD_Y = 8;
  /** A gap this long between readings breaks the line. */
  const GAP_MS = 250;
  /** Smallest half-range of the cents axis. */
  const MIN_RANGE = 10;

  let canvas: HTMLCanvasElement;
  let width = $state(640);
  /** Half-range of the cents axis: always centered on 0. */
  let range = MIN_RANGE;

  const css = (name: string) => getComputedStyle(canvas).getPropertyValue(name).trim();
  // Not clamped: raw readings past the range run off the plot and are clipped.
  const yOf = (c: number) => PAD_Y + (H - 2 * PAD_Y) * (0.5 - c / (2 * range));

  /** Fit the axis to the smoothed line now in view: grow at once, shrink gently so it doesn't flicker. */
  function fitRange(now: number) {
    const from = now - TRACE_SECONDS * 1000;
    let peak = 0;
    for (const s of samples) {
      if (s.t < from) continue;
      peak = Math.max(peak, Math.abs(s.smooth));
    }
    const target = Math.min(50, Math.max(MIN_RANGE, peak));
    range = target >= range ? target : range + (target - range) * 0.15;
  }

  function draw() {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = devicePixelRatio || 1;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(H * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, H);
    const W = width - PAD_L - PAD_R;
    const now = performance.now();
    const xOf = (t: number) => PAD_L + W * (1 - (now - t) / (TRACE_SECONDS * 1000));
    fitRange(now);

    // In-tune band, same as the dial.
    ctx.fillStyle = css('--good');
    ctx.globalAlpha = 0.15;
    ctx.fillRect(PAD_L, yOf(IN_TUNE_CENTS), W, yOf(-IN_TUNE_CENTS) - yOf(IN_TUNE_CENTS));
    ctx.globalAlpha = 1;

    ctx.lineWidth = 1;
    ctx.strokeStyle = css('--grid');
    ctx.fillStyle = css('--ink-3');
    ctx.font = "11px 'Roboto Mono', monospace";
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const step = [5, 10, 25].find((st) => range / st <= 3) ?? 25;
    const ticks: number[] = [];
    for (let c = -Math.floor(range / step) * step; c <= range; c += step) ticks.push(c);
    for (const c of ticks) {
      const y = Math.round(yOf(c)) + 0.5;
      ctx.strokeStyle = c === 0 ? css('--axis') : css('--grid');
      ctx.beginPath();
      ctx.moveTo(PAD_L, y);
      ctx.lineTo(PAD_L + W, y);
      ctx.stroke();
      ctx.fillText(c > 0 ? `+${c}` : `${c}`, PAD_L - 6, y);
    }

    const line = (key: 'raw' | 'smooth', color: string, lw: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      let prev: TraceSample | null = null;
      for (const s of samples) {
        const x = xOf(s.t);
        const y = yOf(s[key]);
        // Break on a note change (the value wraps) or a pause in readings.
        if (prev && prev.note === s.note && s.t - prev.t < GAP_MS) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
        prev = s;
      }
      ctx.stroke();
    };
    ctx.save();
    ctx.beginPath();
    ctx.rect(PAD_L, 0, W, H);
    ctx.clip();
    line('raw', css('--ink-3'), 1);
    line('smooth', css('--ink-2'), 2);
    ctx.restore();
  }

  onMount(() => {
    let raf = 0;
    const loop = () => {
      const cutoff = performance.now() - TRACE_SECONDS * 1000 - 500;
      let drop = 0;
      while (drop < samples.length && samples[drop].t < cutoff) drop++;
      if (drop) samples.splice(0, drop);
      draw();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  });
</script>

<div class="trace" bind:clientWidth={width}>
  <canvas bind:this={canvas} style:height={`${H}px`} aria-label={ai('Cents over time')}></canvas>
  <div class="key">
    <span><i class="raw"></i>{ai('Raw')}</span>
    <span><i class="smooth"></i>{ai('Smoothed')}</span>
  </div>
</div>

<style>
  .trace {
    width: 100%;
  }
  canvas {
    display: block;
    width: 100%;
  }
  .key {
    display: flex;
    justify-content: flex-end;
    gap: 1rem;
    margin-top: 0.3rem;
    font-size: 0.78rem;
    color: var(--ink-2);
  }
  .key span {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
  }
  .key i {
    display: inline-block;
    width: 16px;
  }
  .raw {
    border-top: 1px solid var(--ink-3);
  }
  .smooth {
    border-top: 2px solid var(--ink-2);
  }
</style>
