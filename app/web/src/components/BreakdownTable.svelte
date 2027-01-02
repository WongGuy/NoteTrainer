<script lang="ts">
  // The detailed results under a round's stats: speed and accuracy, a column for each thing asked.
  import { ai } from '../../../shared/ai';
  import { asShown } from '../../../shared/theory';
  import type { Stats } from '../lib/breakdown';

  type Column = Stats & {
    /** Which of the name's columns this is, when it has several (e.g. an octave). */
    part?: string | number;
    /** Notes per minute before the round. */
    average?: number | null;
  };

  let {
    title,
    partTitle,
    averages = false,
    groups,
  }: {
    /** What the names are. */
    title: string;
    /** What the parts are. Missing: no name has any. */
    partTitle?: string;
    /** Show the averages before the round. */
    averages?: boolean;
    groups: { name: string; columns: Column[] }[];
  } = $props();

  let columns = $derived(groups.flatMap((g) => g.columns));
</script>

<div class="scroll">
  <table class="breakdown">
    <thead>
      <tr><th scope="row">{title}</th>{#each groups as g}<th scope={g.columns.length > 1 ? 'colgroup' : 'col'} colspan={g.columns.length}>{asShown(g.name)}</th>{/each}</tr>
      {#if partTitle}
        <tr class="parts"><th scope="row">{partTitle}</th>{#each columns as c}<th scope="col">{c.part ?? ''}</th>{/each}</tr>
      {/if}
    </thead>
    <tbody class="num">
      <tr><th scope="row">{ai('notes/min')}</th>{#each columns as c}<td>{c.perMinute ?? '–'}</td>{/each}</tr>
      {#if averages}
        <tr><th scope="row">{ai('average')}</th>{#each columns as c}<td>{c.average == null ? '–' : Math.round(c.average)}</td>{/each}</tr>
      {/if}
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
  th[scope^='col'] {
    font-size: 1.15rem;
  }
  .parts th[scope='col'] {
    color: var(--ink-2);
    font-size: 0.95rem;
  }
  td {
    color: var(--accent-ink);
  }
</style>
