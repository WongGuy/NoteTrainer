<script lang="ts">
  import { ai } from '../../../shared/ai';
  import { ROOTS } from '../../../shared/theory';
  import { BLACK_KEYS, KEY_ROWS, NATURALS, NOTE_PRESETS, sameSet, toggled } from '../lib/noteChoices';

  let { roots, onChange }: { roots: string[]; onChange: (roots: string[]) => void } = $props();

  // Laid out like a piano: naturals are the white keys along the bottom; each
  // black key's sharp and flat spelling sit above, centred on the gap between
  // its two white keys. The grid has two columns per white key, so a black key
  // starts at column 2i + 2, half a key to the right of white key i.
  const keys = [
    ...BLACK_KEYS.flatMap((b) => [
      { r: b.sharp, row: 1, col: 2 * b.after + 2 },
      { r: b.flat, row: 2, col: 2 * b.after + 2 },
    ]),
    ...NATURALS.map((r, i) => ({ r, row: 3, col: 2 * i + 1 })),
  ];

  const toggleRoot = (r: string) => onChange(toggled(roots, r, ROOTS));
</script>

<div class="picker-head">
  <h2>{ai('Roots')}</h2>
  <div class="chips">
    {#each NOTE_PRESETS as p}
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

<h3>{ai('Scales')}</h3>
<div class="keys">
  {#each KEY_ROWS as k}
    <button
      class="key"
      class:sel={sameSet(roots, k.roots)}
      onclick={() => onChange([...k.roots])}
      title={ai(`${k.major} major / ${k.minor} minor: ${k.roots.join(' ')}`)}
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
    font-weight: 400;
    white-space: nowrap;
  }
  .sep {
    color: var(--ink-2);
    font-weight: 400;
  }
</style>
