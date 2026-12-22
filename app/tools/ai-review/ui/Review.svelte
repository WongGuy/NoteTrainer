<script lang="ts">
  import { onMount } from 'svelte';
  import { ai } from '../../../shared/ai';
  import type { Action, Item } from '../types';
  import Decide from './Decide.svelte';
  import Preview from './Preview.svelte';
  import { apply, count, current, decisions, load, matches, removals, scanPlaces, select, st, visible, type Filter } from './state.svelte';

  const FILTERS: [Filter, string][] = [
    ['concern', ai('Concerns')],
    ['todo', ai('Undecided')],
    ['accept', ai('Accept')],
    ['remove', ai('Remove')],
    ['rewrite', ai('Rewrite')],
    ['all', ai('All')],
  ];
  const MARKS: Record<Action, string> = { accept: '✓', remove: '✗', rewrite: '✎' };

  let filters = $derived(FILTERS.filter(([id]) => id !== 'concern' || st.items.some((i) => i.concern)));
  let item = $derived(current());
  let groups = $derived.by(() => {
    const out: { file: string; items: Item[] }[] = [];
    for (const i of visible()) {
      if (out.at(-1)?.file !== i.file) out.push({ file: i.file, items: [] });
      out.at(-1)!.items.push(i);
    }
    return out;
  });
  const fileName = (f: string) => f.replace(/^web\/src\//, '');

  let toApply = $derived(count('accept') + count('rewrite'));
  let toRemove = $derived(count('remove'));
  let copied = $state(false);
  async function copyRemovals() {
    await navigator.clipboard.writeText(removals());
    copied = true;
    setTimeout(() => (copied = false), 1500);
  }

  let list: HTMLElement;
  $effect(() => {
    void [st.id, st.items];
    list?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  });

  onMount(() => {
    load().then(scanPlaces, (e: Error) => (st.error = e.message));
    const onHash = () => location.hash && select(location.hash.slice(1));
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  });
</script>

<div class="page">
  <aside>
    <input type="search" aria-label={ai('Search')} placeholder={ai('Search')} bind:value={st.search} />
    <div class="filters" role="group" aria-label={ai('Show')}>
      {#each filters as [id, label] (id)}
        <button aria-pressed={st.filter === id} onclick={() => (st.filter = id)}
          >{label} <span class="num">{st.items.filter((i) => matches(i, id)).length}</span></button
        >
      {/each}
    </div>
    <nav bind:this={list}>
      {#each groups as g (g.file)}
        <h2>{fileName(g.file)}</h2>
        {#each g.items as i (i.id)}
          {@const d = decisions.get(i.id)}
          <button class="item {d?.action ?? (i.concern ? 'concern' : '')}" aria-current={i.id === st.id ? 'true' : undefined} onclick={() => select(i.id)}>
            <span class="mark">{d ? MARKS[d.action] : i.concern ? '!' : ''}</span>
            <span class="text">{d?.text ?? i.text}</span>
          </button>
        {/each}
      {/each}
    </nav>
  </aside>
  <main>
    <header>
      <div class="status" role="status">
        {#if st.error}<span class="error">{st.error}</span>{/if}
        {#each st.problems as p}<span class="error">{p}</span>{/each}
        {#if st.applied != null}<span>{ai(`${st.applied} applied`)}</span>{/if}
      </div>
      {#if toRemove}<button onclick={copyRemovals}>{copied ? ai('Copied') : ai(`Copy Removals ${toRemove}`)}</button>{/if}
      <button class="primary" disabled={!toApply || st.busy} onclick={apply}>{toApply ? ai(`Apply ${toApply}`) : ai('Apply')}</button>
    </header>
    {#if item}
      <Preview {item} />
      {#key `${item.id}|${st.version}`}<Decide {item} />{/key}
    {/if}
  </main>
</div>

<style>
  .page {
    display: grid;
    grid-template-columns: 21rem minmax(0, 1fr);
    height: 100vh;
  }
  aside {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    min-height: 0;
    padding: 0.75rem 0 0 0.75rem;
    border-right: 1px solid var(--line);
  }
  input[type='search'],
  .filters {
    margin-right: 0.75rem;
  }
  .filters {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }
  .filters button {
    padding: 0.2rem 0.5rem;
    font-size: 13px;
  }
  .filters button[aria-pressed='true'] {
    background: var(--ink);
    border-color: var(--ink);
    color: var(--panel);
  }
  .num {
    font-variant-numeric: tabular-nums;
    opacity: 0.7;
  }
  nav {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 0 0.75rem 1rem 0;
  }
  h2 {
    position: sticky;
    top: 0;
    margin: 0;
    padding: 0.5rem 0.4rem 0.25rem;
    background: var(--bg);
    font-size: 12px;
    font-weight: 600;
    color: var(--ink-2);
  }
  .item {
    display: grid;
    grid-template-columns: 1.1rem minmax(0, 1fr);
    gap: 0.3rem;
    width: 100%;
    padding: 0.3rem 0.4rem;
    border: 0;
    background: none;
    text-align: left;
    scroll-margin: 2.2rem 0 1rem;
  }
  .item[aria-current] {
    background: var(--fill);
    box-shadow: inset 3px 0 var(--here);
  }
  .text {
    overflow: hidden;
    white-space: pre;
    text-overflow: ellipsis;
  }
  .concern .mark {
    color: var(--concern);
    font-weight: 700;
  }
  .accept .mark {
    color: var(--accept);
  }
  .remove .mark {
    color: var(--remove);
  }
  .remove .text {
    text-decoration: line-through;
  }
  .rewrite .mark {
    color: var(--rewrite);
  }
  main {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    min-width: 0;
    min-height: 0;
    padding: 0.75rem 1rem 1rem;
  }
  header {
    display: flex;
    align-items: center;
    gap: 0.6rem;
  }
  .status {
    display: flex;
    flex-wrap: wrap;
    gap: 0.2rem 1rem;
    margin-right: auto;
    color: var(--ink-2);
  }
  .error {
    color: var(--remove);
  }
  .primary:not(:disabled) {
    background: var(--ink);
    border-color: var(--ink);
    color: var(--panel);
  }
  .primary:hover:not(:disabled) {
    background: var(--ink-2);
  }
  /* The frames that look for texts: drawn (a hidden page wouldn't be), but out of sight. */
  :global(iframe.scan) {
    position: fixed;
    inset: 0;
    width: 1280px;
    height: 800px;
    border: 0;
    opacity: 0;
    z-index: -1;
    pointer-events: none;
  }
</style>
