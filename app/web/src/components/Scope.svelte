<script lang="ts">
  import { ai } from '../../../shared/ai';
  /**
   * Live view of what the note detector sees over the last few seconds:
   * - Level lane: short-term level (dBFS) against the noise gate.
   * - Pick lane: the pick signal (how far the level jumps, dB) against pick sensitivity.
   * - Markers for every pick: its note, "same" (ignored as part of the previous pick)
   *   or "?" (no clear pitch).
   * The two threshold lines can be dragged. Beside the plot: the page's own
   * readouts (`children`), then the legend.
   */
  import { onMount, type Snippet } from 'svelte';
  import { scope, SCOPE_CAP, type ScopeMark } from '../lib/audio/scope';
  import { SHARP_NAMES, mod12, asShown } from '../../../shared/theory';

  /** Compact note name for markers: "G♯2". */
  const short = (midi: number) => {
    const m = Math.round(midi);
    return `${asShown(SHARP_NAMES[mod12(m)])}${Math.floor(m / 12) - 1}`;
  };

  let {
    sampleRate,
    gateDb,
    onsetDb,
    onGate,
    onOnset,
    children,
  }: {
    sampleRate: number;
    gateDb: number;
    onsetDb: number;
    onGate: (v: number) => void;
    onOnset: (v: number) => void;
    children?: Snippet;
  } = $props();

  const SECONDS = 6;
  const H = 260;
  const PAD_L = 54;
  const PAD_R = 10;
  const LEVEL_TOP = 30;
  const LEVEL_H = 128;
  const PICK_TOP = LEVEL_TOP + LEVEL_H + 16;
  const PICK_H = 62;
  const LEVEL_MIN = -90;
  const PICK_MAX = 24;

  let canvas: HTMLCanvasElement;
  let width = $state(800);
  let frozen = $state(false);
  let clipping = $state(false);
  let hover = $state<{ ago: number; level: number; onset: number } | null>(null);
  let dragging: 'gate' | 'onset' | null = null;
  /** Pointer x while over the canvas, so the readout follows the scrolling trace. */
  let hoverPx: number | null = null;
  let cursor = $state('crosshair');

  type Snap = { end: number; hop: number; level: Float32Array; onset: Float32Array; flags: Uint32Array; marks: ScopeMark[] };
  let snap: Snap | null = null;

  function source(): Snap {
    return (
      snap ?? {
        end: scope.end,
        hop: scope.hopFrames,
        level: scope.level,
        onset: scope.onset,
        flags: scope.flags,
        marks: scope.marks,
      }
    );
  }

  function toggleFreeze() {
    frozen = !frozen;
    snap = frozen
      ? {
          end: scope.end,
          hop: scope.hopFrames,
          level: scope.level.slice(),
          onset: scope.onset.slice(),
          flags: scope.flags.slice(),
          marks: scope.marks.map((m) => ({ ...m })),
        }
      : null;
  }

  const plotW = () => width - PAD_L - PAD_R;
  const yLevel = (db: number) => LEVEL_TOP + LEVEL_H * (1 - (Math.max(LEVEL_MIN, Math.min(0, db)) - LEVEL_MIN) / -LEVEL_MIN);
  const levelAt = (y: number) => LEVEL_MIN + (1 - (y - LEVEL_TOP) / LEVEL_H) * -LEVEL_MIN;
  const yPick = (db: number) => PICK_TOP + PICK_H * (1 - Math.max(0, Math.min(PICK_MAX, db)) / PICK_MAX);
  const pickAt = (y: number) => (1 - (y - PICK_TOP) / PICK_H) * PICK_MAX;

  function css(name: string) {
    return getComputedStyle(canvas).getPropertyValue(name).trim();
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
    const c = {
      ink: css('--ink'),
      ink2: css('--ink-2'),
      ink3: css('--ink-3'),
      grid: css('--grid'),
      axis: css('--axis'),
      level: css('--accent'),
      pick: '#e76624',
      warn: css('--warn'),
      bad: css('--bad'),
      bg: css('--bg-color'),
    };
    const s = source();
    const W = plotW();
    ctx.font = "11px 'Roboto Mono', monospace";
    ctx.textBaseline = 'middle';

    // Grid and axes (recessive).
    ctx.lineWidth = 1;
    ctx.strokeStyle = c.grid;
    ctx.fillStyle = c.ink3;
    ctx.textAlign = 'right';
    for (const db of [-80, -60, -40, -20, 0]) {
      const y = Math.round(yLevel(db)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(PAD_L, y);
      ctx.lineTo(PAD_L + W, y);
      ctx.stroke();
      ctx.fillText(`${db}`, PAD_L - 6, y);
    }
    for (const db of [0, 10, 20]) {
      const y = Math.round(yPick(db)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(PAD_L, y);
      ctx.lineTo(PAD_L + W, y);
      ctx.stroke();
      ctx.fillText(`${db}`, PAD_L - 6, y);
    }
    ctx.save();
    ctx.translate(12, LEVEL_TOP + LEVEL_H / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.fillStyle = c.ink2;
    ctx.fillText('Level dBFS', 0, 0);
    ctx.restore();
    ctx.save();
    ctx.translate(12, PICK_TOP + PICK_H / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.fillStyle = c.ink2;
    ctx.fillText('Pick dB', 0, 0);
    ctx.restore();

    const timeY = PICK_TOP + PICK_H + 12;
    ctx.textAlign = 'center';
    ctx.fillStyle = c.ink3;
    for (let sec = SECONDS; sec >= 0; sec--) {
      const x = PAD_L + W * (1 - sec / SECONDS);
      ctx.fillText(sec === 0 ? 'now' : `−${sec} s`, Math.min(x, PAD_L + W - 12), timeY);
    }

    if (!s.hop || !sampleRate) {
      ctx.fillStyle = c.ink2;
      ctx.fillText(ai('Waiting for audio…'), PAD_L + W / 2, LEVEL_TOP + LEVEL_H / 2);
      return;
    }

    const n = Math.round((SECONDS * sampleRate) / s.hop);
    const start = s.end - n;
    const colW = W / n;
    const xOf = (i: number) => PAD_L + (i - start) * colW;
    const from = Math.max(start, s.end - SCOPE_CAP, 0);

    // Level and pick columns, grey where the level is under the noise gate.
    const paths = { lvOn: new Path2D(), lvOff: new Path2D(), pkOn: new Path2D(), pkOff: new Path2D(), clip: new Path2D() };
    const levelBase = LEVEL_TOP + LEVEL_H;
    const pickBase = PICK_TOP + PICK_H;
    const w = Math.max(1, colW + 0.25);
    for (let i = from; i < s.end; i++) {
      const k = i % SCOPE_CAP;
      const x = xOf(i);
      const lv = s.level[k];
      const open = lv >= gateDb;
      const yl = yLevel(lv);
      (open ? paths.lvOn : paths.lvOff).rect(x, yl, w, levelBase - yl);
      const yp = yPick(s.onset[k]);
      if (pickBase - yp > 0.5) (open ? paths.pkOn : paths.pkOff).rect(x, yp, w, pickBase - yp);
      if (s.flags[k] & 1) paths.clip.rect(x, LEVEL_TOP - 4, w, 4);
    }
    ctx.fillStyle = c.ink3;
    ctx.globalAlpha = 0.55;
    ctx.fill(paths.lvOff);
    ctx.fill(paths.pkOff);
    ctx.globalAlpha = 1;
    ctx.fillStyle = c.level;
    ctx.fill(paths.lvOn);
    ctx.fillStyle = c.pick;
    ctx.fill(paths.pkOn);
    ctx.fillStyle = c.bad;
    ctx.fill(paths.clip);

    // Pick markers with labels (two label rows so close picks don't collide).
    let lastX = [-1e9, -1e9];
    ctx.textAlign = 'center';
    for (const m of s.marks) {
      const x = PAD_L + ((m.frame / s.hop - start) * colW);
      if (x < PAD_L || x > PAD_L + W) continue;
      const style = {
        note: { col: c.ink, dash: [] as number[], label: short(m.midi) + (m.noPick ? '~' : '') },
        repeat: { col: c.ink2, dash: [3, 3], label: 'same' },
        unpitched: { col: c.ink3, dash: [1, 3], label: '?' },
        onset: { col: c.ink2, dash: [1, 2], label: '…' },
        chord: { col: c.ink, dash: [], label: '✓' },
        'wrong-chord': { col: c.ink, dash: [], label: '✗' },
      }[m.kind];
      ctx.strokeStyle = style.col;
      ctx.setLineDash(style.dash);
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, LEVEL_TOP);
      ctx.lineTo(Math.round(x) + 0.5, pickBase);
      ctx.stroke();
      ctx.setLineDash([]);
      // Two label rows; a label that would still overlap is left off (the line stays).
      ctx.font = "11px 'Roboto Mono', monospace";
      const half = ctx.measureText(style.label).width / 2 + 3;
      const row = x - half > lastX[0] ? 0 : x - half > lastX[1] ? 1 : -1;
      if (row >= 0) {
        lastX[row] = x + half;
        ctx.fillStyle = style.col;
        ctx.fillText(style.label, x, 7 + row * 12);
      }
    }
    ctx.font = "11px 'Roboto Mono', monospace";

    // Threshold lines (draggable).
    ctx.strokeStyle = c.warn;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    for (const y of [yLevel(gateDb), yPick(onsetDb)]) {
      ctx.beginPath();
      ctx.moveTo(PAD_L, y);
      ctx.lineTo(PAD_L + W, y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.lineWidth = 1;
    ctx.textAlign = 'left';
    ctx.fillStyle = c.ink;
    const tag = (text: string, y: number, top: number) => {
      const yy = Math.max(top + 7, y - 9);
      const tw = ctx.measureText(text).width;
      ctx.fillStyle = c.bg;
      ctx.globalAlpha = 0.85;
      ctx.fillRect(PAD_L + 4, yy - 7, tw + 8, 14);
      ctx.globalAlpha = 1;
      ctx.fillStyle = c.ink;
      ctx.fillText(text, PAD_L + 8, yy);
    };
    tag(`Noise gate ${gateDb} dBFS`, yLevel(gateDb), LEVEL_TOP);
    tag(`Pick detection threshold ${onsetDb} dB`, yPick(onsetDb), PICK_TOP);

    // Hover crosshair, with its values in the gap between the lanes.
    if (hover) {
      const x = PAD_L + W * (1 - hover.ago / SECONDS);
      ctx.strokeStyle = c.axis;
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, LEVEL_TOP);
      ctx.lineTo(Math.round(x) + 0.5, pickBase);
      ctx.stroke();
      const text = `−${hover.ago.toFixed(2)} s · level ${hover.level.toFixed(0)} dBFS · pick ${hover.onset.toFixed(1)} dB`;
      const half = ctx.measureText(text).width / 2 + 4;
      const mid = Math.max(PAD_L + half, Math.min(PAD_L + W - half, x));
      const y = (levelBase + PICK_TOP) / 2;
      ctx.fillStyle = c.bg;
      ctx.fillRect(mid - half, y - 7, half * 2, 14);
      ctx.textAlign = 'center';
      ctx.fillStyle = c.ink;
      ctx.fillText(text, mid, y);
    }
  }

  function updateHover(px: number) {
    const s = source();
    const W = plotW();
    if (!s.hop || px < PAD_L || px > PAD_L + W) {
      hover = null;
      return;
    }
    const ago = (1 - (px - PAD_L) / W) * SECONDS;
    const i = Math.floor(s.end - (ago * sampleRate) / s.hop);
    if (i < 0 || i >= s.end || i < s.end - SCOPE_CAP) {
      hover = null;
      return;
    }
    hover = { ago, level: s.level[i % SCOPE_CAP], onset: s.onset[i % SCOPE_CAP] };
  }

  function target(y: number): 'gate' | 'onset' | null {
    if (Math.abs(y - yLevel(gateDb)) <= 7) return 'gate';
    if (Math.abs(y - yPick(onsetDb)) <= 7) return 'onset';
    return null;
  }

  function pos(e: PointerEvent) {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function onDown(e: PointerEvent) {
    const p = pos(e);
    dragging = target(p.y);
    if (dragging) {
      canvas.setPointerCapture(e.pointerId);
      e.preventDefault();
    }
  }

  function onMove(e: PointerEvent) {
    const p = pos(e);
    if (dragging === 'gate') {
      onGate(Math.round(Math.max(-100, Math.min(0, levelAt(p.y)))));
    } else if (dragging === 'onset') {
      onOnset(Math.round(Math.max(0.5, Math.min(20, pickAt(p.y))) * 2) / 2);
    }
    cursor = dragging || target(p.y) ? 'ns-resize' : 'crosshair';
    hoverPx = p.x;
    updateHover(p.x);
  }

  function onUp(e: PointerEvent) {
    dragging = null;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
  }

  onMount(() => {
    let raf = 0;
    const loop = () => {
      if (hoverPx != null && !frozen) updateHover(hoverPx);
      draw();
      clipping = performance.now() - scope.lastClipMs < 3000;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  });
</script>

<div class="scope">
  <div class="side">
    {@render children?.()}
    <div class="legend">
      <div class="swatches">
        <span><i class="sw" style:background="var(--accent)"></i>Level</span>
        <span><i class="sw" style:background="#e76624"></i>Pick signal</span>
        <span><i class="sw" style:background="var(--bad)"></i>Clipping</span>
        <span><i class="sw grey"></i>Below noise gate</span>
        <span><i class="line"></i>Threshold</span>
      </div>
      <div class="marks">
        <b>A2</b><span>{ai('note')}</span>
        <b class="dim">{ai('same')}</b><span>{ai('part of the previous pick')}</span>
        <b class="dim">?</b><span>Pick detected without pitch</span>
        <b class="dim">A2~</b><span>Note detected without pick</span>
      </div>
      <button class="ghost" onclick={toggleFreeze}>{frozen ? 'Resume' : 'Freeze'}</button>
    </div>
  </div>
  <div class="plot" bind:clientWidth={width}>
    <canvas
      bind:this={canvas}
      style:height={`${H}px`}
      style:cursor
      onpointerdown={onDown}
      onpointermove={onMove}
      onpointerup={onUp}
      onpointerleave={() => {
        hoverPx = null;
        hover = null;
      }}
      aria-label="Live detector view: input level against the noise gate, pick signal against the pick detection threshold, and each detected pick"
    ></canvas>
  </div>
  {#if clipping}
    <p class="clip" role="alert">
      ⚠ Clipping: the input is hitting full scale before it reaches Turtlepick. Turn down the gain on your audio interface (the input gain here comes after clipping and can't undo it).
    </p>
  {/if}
</div>

<style>
  .scope {
    display: grid;
    gap: 1rem 1.5rem;
  }
  /* Readouts and legend, as tall as the plot: readouts at its top, legend at its foot. */
  .side {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 0.6rem;
    font-size: 0.75rem;
    line-height: 1.35;
  }
  .plot {
    min-width: 0;
  }
  @media (min-width: 900px) {
    .scope {
      grid-template-columns: 20rem 1fr;
    }
  }
  canvas {
    display: block;
    width: 100%;
    touch-action: none;
  }
  .legend {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 0.25rem 0.5rem;
    align-items: end;
    color: var(--ink-2);
  }
  .swatches {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    gap: 0.1rem 1rem;
  }
  .swatches span {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
  }
  .marks {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.1rem 0.6rem;
  }
  .legend button {
    font-size: 0.85rem;
    padding: 0;
  }
  .legend b {
    color: var(--ink);
  }
  .legend b.dim {
    color: var(--ink-2);
    font-weight: 400;
  }
  .sw {
    width: 10px;
    height: 10px;
    border-radius: 2px;
    display: inline-block;
  }
  .sw.grey {
    background: var(--ink-3);
    opacity: 0.55;
  }
  .line {
    width: 16px;
    border-top: 2px dashed var(--warn);
    display: inline-block;
  }
  .clip {
    grid-column: 1 / -1;
    margin: 0;
    color: var(--bad-ink);
    font-size: 0.85rem;
  }
</style>
