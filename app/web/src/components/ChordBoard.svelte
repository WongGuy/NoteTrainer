<script lang="ts">
  // A chord on the four frets it is played in, high string on top, its strings'
  // intervals on the left. Each moves to its fret once played, or when the chord has to
  // be shown. With the root placed it is on its fret from the start, in the same column
  // for every shape, so that it says nothing of the rest. A filled note is still to play,
  // a ring has been. An open board says nothing of the shape, which is the
  // player's choice: only what was played is on it.
  import { ai } from '../../../shared/ai';
  import { AROUND_ROOT, SHAPE_FRETS, shapeFrets, type Voicing } from '../../../shared/chordShapes';
  import { pitchAt } from '../../../shared/fretboard';
  import { stringNames } from '../../../shared/instruments';
  import { asShown } from '../../../shared/theory';

  let {
    voicing,
    name,
    tuning,
    picked = [],
    reveal = false,
    byFret = false,
    rootFirst = false,
    order,
    open = false,
  }: {
    /** Missing: any, and none played yet. */
    voicing?: Voicing;
    name: string;
    /** Open strings, lowest first. */
    tuning: readonly number[];
    /** Strings already played. */
    picked?: readonly number[];
    /** Show every note's fret. */
    reveal?: boolean;
    /** Say where on the neck it is, as far as it shows: the root's fret is numbered. */
    byFret?: boolean;
    /** The root is in place from the start, with as much neck around it whatever the shape. */
    rootFirst?: boolean;
    /** Strings in the order to play them, numbered on their notes (tools/chord-recorder). */
    order?: readonly number[];
    open?: boolean;
  } = $props();

  // Geometry, in viewBox units.
  const NECK_W = 296;
  const ROW_H = 34;
  const LEFT = 46;
  const RIGHT = 6;
  const PAD = 6;
  const NUMBER_H = 26;
  const W = LEFT + NECK_W + RIGHT;
  const SINGLE = [3, 5, 7, 9, 15, 17, 19, 21];

  let names = $derived(stringNames(tuning));
  let neckH = $derived(tuning.length * ROW_H);
  /** Nothing to show yet of a chord that can be played anywhere. */
  let blank = $derived(!voicing || (open && !reveal && !picked.length));
  let whole = $derived(!!voicing && (!open || reveal || picked.length === voicing.notes.length));
  let lo = $derived(voicing ? voicing.rootFret + (rootFirst ? -AROUND_ROOT[0] : voicing.shape.low) : 1);
  let count = $derived(rootFirst ? AROUND_ROOT[0] + 1 + AROUND_ROOT[1] : voicing && !blank ? shapeFrets(voicing.shape) : SHAPE_FRETS);
  let fretW = $derived(NECK_W / count);
  let frets = $derived(Array.from({ length: count }, (_, i) => lo + i).filter((f) => f >= 1));
  /** Where the neck starts: further in when the root is near the nut. */
  let neckX = $derived(LEFT + (frets[0] - lo) * fretW);
  let numbered = $derived(byFret && !blank);
  /** The root's place shows: from the start, or it was played, or the whole chord was where it isn't. */
  let rootPlaced = $derived(
    !!voicing && (rootFirst || reveal || picked.length === voicing.notes.length || (voicing.shape.rootPlayed && picked.includes(voicing.shape.rootString))),
  );
  /** The fret that is numbered: the root's, or on an open board one that was played. */
  let number = $derived(whole ? (rootPlaced ? voicing?.rootFret : undefined) : voicing?.notes.find((n) => n.string === picked[0])?.fret);
  /** Middle of a fret's column, and of a string's row. */
  const fx = (f: number) => LEFT + (f - lo + 0.5) * fretW;
  const sy = (s: number) => PAD + (s - 0.5) * ROW_H;
  let rootString = $derived(voicing?.shape.rootString ?? 0);
  let label = $derived.by(() => {
    if (!voicing || open) return name;
    const root = voicing.shape.rootPlayed || rootPlaced ? ai(`${name}, root on ${names[rootString - 1]} string`) : name;
    return byFret && rootPlaced ? ai(`${root}, fret ${voicing.rootFret}`) : root;
  });
</script>

<svg
  viewBox={`0 0 ${W} ${neckH + 2 * PAD + NUMBER_H}`}
  role="img"
  aria-label={label}
  data-shape={voicing?.shape.id}
  data-root={voicing && `${rootString}:${voicing.rootFret}`}
>
  <rect x={neckX} y={PAD} width={LEFT + NECK_W - neckX} height={neckH} class="neck" />
  {#if numbered}
    {#each frets as f}
      {#if SINGLE.includes(f)}
        <circle cx={fx(f)} cy={PAD + neckH / 2} r="6" class="inlay" />
      {:else if f === 12}
        <circle cx={fx(f)} cy={PAD + 2 * ROW_H} r="6" class="inlay" />
        <circle cx={fx(f)} cy={PAD + neckH - 2 * ROW_H} r="6" class="inlay" />
      {/if}
    {/each}
  {/if}
  {#each frets as f, i}
    <line x1={fx(f) - fretW / 2} x2={fx(f) - fretW / 2} y1={PAD} y2={PAD + neckH} class="wire" class:nut={numbered && f === 1} />
    {#if i === frets.length - 1}<line x1={fx(f) + fretW / 2} x2={fx(f) + fretW / 2} y1={PAD} y2={PAD + neckH} class="wire" />{/if}
  {/each}
  {#each names as _, i}
    <line x1={neckX} x2={LEFT + NECK_W} y1={sy(i + 1)} y2={sy(i + 1)} class="string" stroke-width={0.9 + (64 - pitchAt(i + 1, 0, tuning)) * 0.0625} />
  {/each}
  {#if voicing && whole && rootPlaced && !voicing.shape.rootPlayed}
    <circle cx={fx(voicing.rootFret)} cy={sy(rootString)} r="15" class="unplayed" />
    <text x={fx(voicing.rootFret)} y={sy(rootString) + 5.5} class="unplayed-label">R</text>
  {/if}
  {#if voicing && !blank}{#key open ? `${voicing.shape.id} ${voicing.rootFret}` : voicing.shape.id}
    {#each names as _, i}
      {@const s = i + 1}
      {@const note = voicing.notes.find((n) => n.string === s)}
      {#if note}
        {@const done = picked.includes(s)}
        {@const root = voicing.shape.rootPlayed && s === rootString}
        {@const placed = done || reveal || (root && rootPlaced)}
        {#if whole || done}<g
          class="tone"
          style:transform={`translate(${placed ? fx(note.fret) : LEFT - 20}px, ${sy(s)}px)`}
          data-string={placed ? s : undefined}
          data-fret={placed ? note.fret : undefined}
          class:done
        >
          <circle r="15.5" class="note" class:root class:done />
          <text y="5.5" class="in" class:done>{order ? order.indexOf(s) + 1 : root ? 'R' : asShown(note.label)}</text>
        </g>{/if}
      {:else if whole}
        <text x={LEFT - 20} y={sy(s) + 6} class="mute">×</text>
      {/if}
    {/each}
  {/key}{/if}
  {#if numbered && number != null}<text x={fx(number)} y={PAD + neckH + 21} class="fret">{number}</text>{/if}
</svg>

<style>
  svg {
    display: block;
    width: 100%;
    height: auto;
  }
  text {
    font-weight: 700;
    font-size: 15px;
    text-anchor: middle;
  }
  .neck {
    fill: var(--surface-2);
  }
  .inlay {
    fill: color-mix(in oklab, var(--faint-color) 60%, var(--surface-2));
  }
  .wire {
    stroke: color-mix(in oklab, var(--faint-color) 45%, var(--surface-2));
    stroke-width: 2;
  }
  .wire.nut {
    stroke: var(--sub-color);
    stroke-width: 6;
  }
  .string {
    stroke: var(--faint-color);
  }
  .tone {
    transition: transform 180ms ease-out;
  }
  @media (prefers-reduced-motion: reduce) {
    .tone {
      transition: none;
    }
  }
  .note {
    fill: var(--text-color);
    stroke: var(--text-color);
    stroke-width: 3;
  }
  .note.root {
    fill: var(--main-color);
    stroke: var(--main-color);
  }
  .note.done {
    fill: var(--surface-2);
    stroke: var(--good);
  }
  .in {
    fill: var(--bg-color);
  }
  .in.done {
    fill: var(--good-ink);
  }
  .unplayed {
    fill: var(--surface-2);
    stroke: var(--sub-color);
    stroke-width: 2.5;
    stroke-dasharray: 5 4.4;
  }
  .unplayed-label,
  .fret {
    fill: var(--sub-color);
  }
  .mute {
    fill: var(--faint-color);
    font-size: 19px;
  }
</style>
