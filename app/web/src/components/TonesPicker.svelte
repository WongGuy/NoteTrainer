<script lang="ts">
  import { ai } from '../../../shared/ai';
  import { INTERVALS } from '../../../shared/theory';
  import { TONE_ORDERS, type ToneOrder } from '../../../shared/types';

  let {
    intervals,
    order,
    onChange,
    onOrder,
  }: {
    intervals: string[];
    order: ToneOrder;
    onChange: (intervals: string[]) => void;
    onOrder: (order: ToneOrder) => void;
  } = $props();

  const ORDER_LABELS: Record<ToneOrder, string> = {
    ascending: ai('Ascending'),
    descending: ai('Descending'),
    random: ai('Random'),
  };

  const CHORDS: { label: string; tones: string[] }[] = [
    { label: ai('Root only'), tones: ['1'] },
    { label: ai('Triad'), tones: ['1', '3', '5'] },
    { label: ai('Minor triad'), tones: ['1', 'b3', '5'] },
    { label: 'maj7', tones: ['1', '3', '5', '7'] },
    { label: '7', tones: ['1', '3', '5', 'b7'] },
    { label: 'm7', tones: ['1', 'b3', '5', 'b7'] },
  ];

  const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

  function toggleInterval(i: string) {
    const has = intervals.includes(i);
    if (has && intervals.length === 1) return; // at least one tone
    onChange(INTERVALS.map((x) => x.name).filter((x) => (x === i ? !has : intervals.includes(x))));
  }
</script>

<div class="picker-head">
  <h2>{ai('Tones')}</h2>
  <div class="chips">
    {#each CHORDS as c}
      <button class="chip" class:sel={sameSet(intervals, c.tones)} onclick={() => onChange(c.tones)}>{c.label}</button>
    {/each}
  </div>
</div>
<div class="tones">
  {#each INTERVALS as i}
    <label class="toggle" class:on={intervals.includes(i.name)}>
      <input type="checkbox" checked={intervals.includes(i.name)} onchange={() => toggleInterval(i.name)} />
      {i.name}
    </label>
  {/each}
</div>

<h3>{ai('Order')}</h3>
<div class="order" role="radiogroup" aria-label={ai('Tone order')}>
  {#each TONE_ORDERS as o}
    <button role="radio" aria-checked={order === o} class:sel={order === o} onclick={() => onOrder(o)}>{ORDER_LABELS[o]}</button>
  {/each}
</div>

<style>
  .tones {
    display: grid;
    grid-template-columns: repeat(8, 1fr);
    gap: 0.35rem;
  }
  h3 {
    margin: 1rem 0 0.5rem;
  }
  .order {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 0.35rem;
  }
  .order button {
    padding: 0.35rem 0.2rem;
    font-size: 0.9rem;
    font-weight: 400;
  }
</style>
