<script lang="ts">
  import { KEY_PAIRS, ROOTS } from '../../../shared/theory';

  let { roots, onChange }: { roots: string[]; onChange: (roots: string[]) => void } = $props();

  // Laid out like a piano: naturals are the white keys along the bottom; each
  // black key's sharp and flat spelling sit above, centred on the gap between
  // its two white keys. The grid has two columns per white key, so a black key
  // starts at column 2i + 2, half a key to the right of white key i.
  const NATURALS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
  const BLACK: { after: number; sharp: string; flat: string }[] = [
    { after: 0, sharp: 'C#', flat: 'Db' },
    { after: 1, sharp: 'D#', flat: 'Eb' },
    { after: 3, sharp: 'F#', flat: 'Gb' },
    { after: 4, sharp: 'G#', flat: 'Ab' },
    { after: 5, sharp: 'A#', flat: 'Bb' },
  ];
  const keys = [
    ...BLACK.flatMap((b) => [
      { r: b.sharp, row: 1, col: 2 * b.after + 2 },
      { r: b.flat, row: 2, col: 2 * b.after + 2 },
    ]),
    ...NATURALS.map((r, i) => ({ r, row: 3, col: 2 * i + 1 })),
  ];

  const PRESETS: { label: string; roots: readonly string[] }[] = [
    { label: 'All', roots: ROOTS },
    { label: 'Naturals', roots: ['C', 'D', 'E', 'F', 'G', 'A', 'B'] },
    { label: 'Sharps', roots: ['C#', 'D#', 'F#', 'G#', 'A#'] },
    { label: 'Flats', roots: ['Db', 'Eb', 'Gb', 'Ab', 'Bb'] },
  ];

  // Two rows that wrap like the circle of fifths: sharp keys left to right, then
  // flat keys back from F (under C) to F# (under B).
  const keyRows = [...KEY_PAIRS.slice(0, 6), ...KEY_PAIRS.slice(6).reverse()];

  const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

  function toggleRoot(r: string) {
    const has = roots.includes(r);
    if (has && roots.length === 1) return; // at least one root
    onChange(has ? roots.filter((x) => x !== r) : ROOTS.filter((x) => x === r || roots.includes(x)));
  }
</script>

<div class="picker-head">
  <h2>Roots</h2>
  <div class="chips">
    {#each PRESETS as p}
      <button class="chip" class:sel={sameSet(roots, p.roots)} onclick={() => onChange([...p.roots])}>{p.label}</button>
    {/each}
  </div>
</div>
<div class="roots">
  {#each keys as k (k.r)}
    <label class="toggle" class:on={roots.includes(k.r)} class:white={k.row === 3} style:grid-row={k.row} style:grid-column={`${k.col} / span 2`}>
      <input type="checkbox" checked={roots.includes(k.r)} onchange={() => toggleRoot(k.r)} />
      {k.r}
    </label>
  {/each}
</div>

<h3>Scales</h3>
<div class="keys">
  {#each keyRows as k}
    <button
      class="key"
      class:sel={sameSet(roots, k.roots)}
      onclick={() => onChange([...k.roots])}
      title={`${k.major} major / ${k.minor} minor: ${k.roots.join(' ')}`}
    >
      <span>{k.major}</span><span class="sep" aria-hidden="true">|</span><span>{k.minor}m</span>
    </button>
  {/each}
</div>

<style>
  .roots {
    display: grid;
    grid-template-columns: repeat(14, 1fr);
    gap: 0.35rem;
  }
  .white {
    padding-block: 0.7rem;
  }
  h3 {
    margin: 1rem 0 0.5rem;
  }
  .keys {
    display: grid;
    grid-template-columns: repeat(6, 1fr);
    gap: 0.35rem;
  }
  .key {
    display: flex;
    justify-content: center;
    gap: 0.2rem;
    padding: 0.35rem 0.2rem;
    font-size: 0.9rem;
    font-weight: 600;
    white-space: nowrap;
  }
  .sep {
    color: var(--ink-2);
    font-weight: 400;
  }
  .sel {
    background: rgba(51, 140, 237, 0.18);
    border-color: var(--accent);
  }
</style>
