<script lang="ts">
  // Speed over time, one line per box played: the mean of its squares' averages
  // over their newest 30 tries, after each day or session, shaded from its
  // slowest square to its fastest. A selected box shows a thin line per square.
  // Always speed, whatever the board above is colored by.
  import { ai } from '../../../shared/ai';
  import { labelNames, pitchAt, type FretBox } from '../../../shared/fretboard';
  import { mod12, asShown } from '../../../shared/theory';
  import type { FretTally, TallyBy } from '../../../shared/types';
  import { boxTrends, bucketOf, tallyValue, tallyWhen, type BoxStats } from '../lib/fretTrend';
  import { trendSlots } from '../lib/trendPlot';
  import BoxTip from './BoxTip.svelte';
  import TrendLines from './TrendLines.svelte';

  let {
    tallies,
    before,
    by,
    tuning,
    hovered = null,
    hoveredSquare = null,
    selected = null,
    onSelect = () => {},
    onHover = () => {},
    onHoverSquare = () => {},
  }: {
    tallies: FretTally[];
    /** How each square stood in each box when the range began. */
    before: FretTally[];
    by: TallyBy;
    tuning: readonly number[];
    /** The box under the pointer on the board (see boxKey): its line shows as hovered. */
    hovered?: string | null;
    /** The square under the pointer on the board: its line shows as hovered if it is in the selected box. */
    hoveredSquare?: { string: number; fret: number } | null;
    /** The box selected, here or on the board (see boxKey): its squares' lines show. */
    selected?: string | null;
    /** A line was clicked (its box), or the chart away from any line (null). */
    onSelect?: (box: FretBox | null) => void;
    /** The line under the pointer here changed (its box, or null). */
    onHover?: (box: FretBox | null) => void;
    /** The selected box's square under the pointer here changed (or null). */
    onHoverSquare?: (c: { string: number; fret: number } | null) => void;
  } = $props();

  let sessions = $derived(by === 'session');

  type SquarePoint = { t: number; v: number; d: FretTally };
  type BoxPoint = BoxStats & { t: number };
  type BoxLine = { key: string; box: FretBox; points: BoxPoint[]; squares: SquarePoint[][] };

  let slots = $derived(trendSlots(tallies.filter((d) => d.box)));
  let boxes = $derived.by((): BoxLine[] => {
    const slotOf = new Map(slots.map((s, i) => [s.key, i]));
    const place = (d: FretTally) => slotOf.get(bucketOf(d))!;
    return boxTrends(tallies, before, 'speed', sessions).map((b) => ({
      ...b,
      points: b.points.map((p) => ({ ...p, t: place(p.first) })),
      squares: b.squares
        .map((l) =>
          l.flatMap((d) => {
            const v = tallyValue(d, 'speed');
            return v == null ? [] : [{ t: place(d), v, d }];
          }),
        )
        .filter((l) => l.length),
    }));
  });

  const squareName = (d: FretTally) => {
    const midi = pitchAt(d.string, d.fret, tuning);
    return `${asShown(labelNames(mod12(midi), 'all').join('/'))} (${Math.floor(midi / 12) - 1})`;
  };
</script>

<TrendLines
  lines={boxes}
  {slots}
  dots={sessions}
  label={sessions ? 'Notes per minute per box, per session' : 'Notes per minute per box, per day'}
  {hovered}
  hoveredSquare={hoveredSquare && (([p]) => p.d.string === hoveredSquare.string && p.d.fret === hoveredSquare.fret)}
  {selected}
  onSelect={(l) => onSelect(l?.box ?? null)}
  onHover={(l) => onHover(l?.box ?? null)}
  onHoverSquare={(p) => onHoverSquare(p && { string: p.d.string, fret: p.d.fret })}
>
  {#snippet tip(line, point)}
    <BoxTip box={line.box} stats={point} colorBy="speed" />
  {/snippet}
  {#snippet squareTip({ v, d })}
    <strong>{squareName(d)}</strong>
    <span class="muted">{ai(`String ${d.string} · fret ${d.fret}`)}</span>
    <span class="num">{Math.round(v)} notes/min · {d.n} {d.n === 1 ? 'try' : 'tries'}</span>
    <span class="muted num">{tallyWhen(d, sessions)}</span>
  {/snippet}
</TrendLines>
