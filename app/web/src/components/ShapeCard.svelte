<script lang="ts">
  // One chord shape, large, with what it changes of the shape it grows from, and a
  // switch to learn it. A note that moved leaves a ring and an arrow; one left out, a cross.
  import { ai } from '../../../shared/ai';
  import { SHAPE_FRETS } from '../../../shared/chordShapes';
  import { inversion, shapeChange, type TreeShape } from '../../../shared/chordTree';

  let {
    shape: s,
    on,
    known,
    far,
    disabled,
    onLearn,
  }: {
    shape: TreeShape;
    on: boolean;
    known: boolean;
    /** More than a small step from anything known. */
    far: boolean;
    disabled: boolean;
    onLearn: (on: boolean) => void;
  } = $props();

  const INVERSION = [ai('root position'), ai('1st inversion'), ai('2nd inversion')];

  // Geometry, in viewBox units.
  const W = 264;
  const PAD = 4;
  const ROW_H = 24;
  const H = 5 * ROW_H;
  const TOP = 13;
  const R = 11;

  let moves = $derived([...s.change.moved].flatMap(([string, was]) => (was ? [{ string, was: was.at, at: s.notes.find((n) => n.string === string)!.at }] : [])));
  /** Every fret the picture needs, the root's too when it isn't played. */
  let frets = $derived([...s.notes.map((n) => n.at), ...moves.map((m) => m.was), ...s.change.gone.map((n) => n.at), ...(s.shape.rootPlayed ? [] : [0])]);
  let lo = $derived(Math.min(...frets));
  let count = $derived(Math.max(SHAPE_FRETS + 1, Math.max(...frets) - lo + 1));
  let fretW = $derived(W / count);
  const fx = (at: number) => PAD + (at - lo + 0.5) * fretW;
  const sy = (string: number) => TOP + (string - 1) * ROW_H;

  let text = $derived(shapeChange(s));
  let title = $derived(s.name ?? (s.chord.id === 'major' ? INVERSION[inversion(s.shape)] : text || ai('same frets')));
  let notes = $derived(s.notes.map((n) => n.label).join(' '));
</script>

<article class:on class:known data-shape={s.shape.id}>
  <svg viewBox={`0 0 ${W + 2 * PAD} ${H + 2 * TOP}`} role="img" aria-label={notes} class:far>
    {#each { length: count + 1 } as _, i}<line x1={PAD + i * fretW} x2={PAD + i * fretW} y1={TOP} y2={TOP + H} class="wire" />{/each}
    {#each [1, 2, 3, 4, 5, 6] as string}<line x1={PAD} x2={PAD + W} y1={sy(string)} y2={sy(string)} class="string" />{/each}
    {#each moves as m}
      {@const d = Math.sign(m.at - m.was)}
      <circle cx={fx(m.was)} cy={sy(m.string)} r="9" class="was" />
      {#if Math.abs(fx(m.at) - fx(m.was)) > 2 * R + 6}
        <path d={`M${fx(m.was) + d * 10} ${sy(m.string)}H${fx(m.at) - d * (R + 3)}m${-d * 5} -4l${d * 5} 4l${-d * 5} 4`} class="arrow" />
      {/if}
    {/each}
    {#each s.change.gone as n}
      <circle cx={fx(n.at)} cy={sy(n.string)} r="9" class="was" />
      <path d={`M${fx(n.at) - 4} ${sy(n.string) - 4}l8 8m0 -8l-8 8`} class="arrow" />
    {/each}
    {#if !s.shape.rootPlayed}
      <circle cx={fx(0)} cy={sy(s.shape.rootString)} r="9" class="was" />
      <text x={fx(0)} y={sy(s.shape.rootString) + 4} class="unplayed">R</text>
    {/if}
    {#each s.notes as n}
      <g class:changed={s.change.moved.has(n.string)} class:root={n.label === '1'}>
        <circle cx={fx(n.at)} cy={sy(n.string)} r={R} class="note" />
        <text x={fx(n.at)} y={sy(n.string) + 4}>{n.label === '1' ? 'R' : n.label}</text>
      </g>
    {/each}
  </svg>
  <div class="foot">
    <span><span class="change">{title}</span>{#if s.parent && s.chord.parent}{ai(`from ${s.parent.name ?? s.parent.chord.label}`)}{/if}</span>
    <input
      type="checkbox"
      role="switch"
      class="switch"
      checked={on}
      {disabled}
      aria-label={ai(`Learn ${notes}`)}
      onchange={(e) => onLearn(e.currentTarget.checked)}
    />
  </div>
</article>

<style>
  article {
    min-width: 0;
    padding: 0.5rem 0.75rem;
    border: 1.5px solid color-mix(in oklab, var(--faint-color) 45%, var(--bg-color));
    border-radius: var(--roundness);
  }
  article.on {
    border-color: var(--main-color);
  }
  article.known {
    background: color-mix(in oklab, var(--main-color) 12%, var(--bg-color));
  }
  svg {
    display: block;
    width: 100%;
    height: auto;
  }
  svg.far {
    opacity: 0.5;
  }
  .wire {
    stroke: color-mix(in oklab, var(--faint-color) 50%, var(--bg-color));
  }
  .string {
    stroke: color-mix(in oklab, var(--faint-color) 80%, var(--bg-color));
  }
  .was {
    fill: var(--bg-color);
    stroke: var(--sub-color);
    stroke-dasharray: 3 3;
  }
  .arrow {
    fill: none;
    stroke: var(--sub-color);
    stroke-width: 1.6;
  }
  .note {
    fill: var(--bg-color);
    stroke: var(--text-color);
    stroke-width: 1.5;
  }
  text {
    fill: var(--text-color);
    font-size: 11px;
    text-anchor: middle;
  }
  .unplayed {
    fill: var(--sub-color);
  }
  .root .note {
    fill: var(--main-color);
    stroke: var(--main-color);
  }
  .changed .note {
    fill: var(--sub-color);
    stroke: var(--sub-color);
  }
  .root text,
  .changed text {
    fill: var(--bg-color);
  }
  .foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    min-height: 2.75rem;
    font-size: 0.85rem;
    line-height: 1.35;
  }
  .change {
    display: block;
    color: var(--sub-color);
  }
</style>
