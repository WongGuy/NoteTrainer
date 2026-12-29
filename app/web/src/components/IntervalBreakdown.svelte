<script lang="ts">
  // A round's speed and accuracy for each interval (or kind of chord) asked, a column each.
  import { ai } from '../../../shared/ai';
  import type { RoundSummary } from '../../../shared/fretboard';
  import { DRILL_INTERVALS } from '../../../shared/intervals';

  let {
    history,
    names = DRILL_INTERVALS,
    title = ai('interval'),
  }: {
    history: RoundSummary['history'];
    /** The intervals a drill can ask, in column order. */
    names?: readonly string[];
    title?: string;
  } = $props();

  let columns = $derived(
    names.flatMap((name) => {
      const tries = history.filter((n) => n.done && n.name === name);
      if (!tries.length) return [];
      const times = tries.filter((n) => !n.interrupted && n.ms != null).map((n) => n.ms!);
      const mean = times.reduce((s, ms) => s + ms, 0) / times.length;
      return {
        name,
        perMinute: mean > 0 ? Math.round(60_000 / mean) : null,
        accuracy: Math.round((100 * tries.filter((n) => !n.misses.length).length) / tries.length),
      };
    }),
  );
</script>

<div class="scroll">
  <table class="by-interval">
    <thead>
      <tr><th scope="row">{title}</th>{#each columns as c}<th scope="col">{c.name}</th>{/each}</tr>
    </thead>
    <tbody class="num">
      <tr><th scope="row">{ai('notes/min')}</th>{#each columns as c}<td>{c.perMinute ?? '–'}</td>{/each}</tr>
      <tr><th scope="row">{ai('acc')}</th>{#each columns as c}<td>{c.accuracy}%</td>{/each}</tr>
    </tbody>
  </table>
</div>

<style>
  .scroll {
    overflow-x: auto;
  }
  table {
    border-collapse: collapse;
  }
  th,
  td {
    font-weight: 400;
    text-align: center;
    padding: 0.15rem 0.7rem;
  }
  th[scope='row'] {
    text-align: left;
    padding-left: 0;
    padding-right: 1.5rem;
    color: var(--ink-3);
    font-size: 0.95rem;
    white-space: nowrap;
  }
  th[scope='col'] {
    font-size: 1.15rem;
  }
  td {
    color: var(--accent-ink);
  }
</style>
