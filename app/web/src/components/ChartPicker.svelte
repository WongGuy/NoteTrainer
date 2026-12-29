<script lang="ts">
  // The chart in use, and a search for another: type part of its title or composer.
  import { tick } from 'svelte';
  import { ai } from '../../../shared/ai';
  import type { Chart } from '../../../shared/chart';

  let { list, chart, onPick }: { list: Chart[]; chart: Chart; onPick: (id: string) => void } = $props();

  let input: HTMLInputElement;
  let menu = $state<HTMLElement>();
  let open = $state(false);
  /** What was typed since it opened; empty shows every chart. */
  let query = $state('');
  let active = $state(0);

  /** Without accents, case and punctuation: "dont" finds "Don't". */
  const plain = (s: string) => s.normalize('NFD').replace(/[^\p{L}\p{N}\s]/gu, '').toLowerCase();

  let index = $derived(open ? list.map((c) => ({ c, title: plain(c.title), all: plain(`${c.title} ${c.composer}`) })) : []);
  let found = $derived.by(() => {
    const q = plain(query).trim();
    if (!q) return index.map((x) => x.c);
    const words = q.split(/\s+/);
    const hits = index.filter((x) => words.every((w) => x.all.includes(w)));
    // Titles that start with it come first.
    return [...hits.filter((x) => x.title.startsWith(q)), ...hits.filter((x) => !x.title.startsWith(q))].map((x) => x.c);
  });

  async function show(at: number, block: ScrollLogicalPosition) {
    active = at;
    await tick();
    menu?.children[at]?.scrollIntoView({ block });
  }

  function start() {
    if (open) return;
    open = true;
    query = '';
    input.select();
    void show(Math.max(0, list.findIndex((c) => c.id === chart.id)), 'center');
  }

  function close() {
    open = false;
    input.value = chart.title;
  }

  function pick(c: Chart) {
    onPick(c.id);
    input.blur(); // the next Space is for the drill
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') input.blur();
    else if (e.key === 'Enter') {
      if (found[active]) pick(found[active]);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (found.length) void show((active + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length, 'nearest');
    } else return;
    e.preventDefault();
  }
</script>

<span class="picker">
  <input
    type="text"
    role="combobox"
    aria-label={ai('Chart')}
    aria-autocomplete="list"
    aria-expanded={open}
    aria-controls="chart-list"
    aria-activedescendant={open && found[active] ? `chart-${found[active].id}` : undefined}
    autocomplete="off"
    spellcheck="false"
    bind:this={input}
    value={chart.title}
    onfocus={start}
    onclick={start}
    onblur={close}
    oninput={() => {
      open = true;
      query = input.value;
      void show(0, 'nearest');
    }}
    onkeydown={onKey}
  />
  {#if open}
    {#if found.length}
      <!-- The search box keeps the focus while the list is used. -->
      <ul id="chart-list" role="listbox" aria-label={ai('Charts')} bind:this={menu} onmousedown={(e) => e.preventDefault()}>
        {#each found as c, i (c.id)}
          <!-- svelte-ignore a11y_click_events_have_key_events (the search box has them) -->
          <li id="chart-{c.id}" role="option" aria-selected={c.id === chart.id} class:active={i === active} onclick={() => pick(c)}>
            {c.title}{#if c.composer}<span class="by">{c.composer}</span>{/if}
          </li>
        {/each}
      </ul>
    {:else}
      <p class="none" role="status">{ai('No matches')}</p>
    {/if}
  {/if}
</span>

<style>
  .picker {
    position: relative;
  }
  input {
    width: 20rem;
    max-width: 100%;
    text-overflow: ellipsis;
  }
  ul,
  .none {
    position: absolute;
    z-index: 10;
    top: calc(100% + 0.3rem);
    left: 0;
    width: max(100%, min(30rem, calc(100vw - 4rem)));
    margin: 0;
    padding: 0.3rem;
    background: var(--sub-alt-color);
    border-radius: var(--roundness);
    box-shadow: 0 0 0 1px var(--faint-color);
  }
  ul {
    max-height: 22rem;
    overflow-y: auto;
    list-style: none;
  }
  .none {
    padding: 0.6rem 0.8rem;
    color: var(--sub-color);
  }
  li {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 1rem;
    padding: 0.3rem 0.5rem;
    border-radius: calc(var(--roundness) / 2);
    cursor: pointer;
  }
  .by {
    font-size: 0.8rem;
    color: var(--sub-color);
    text-align: right;
  }
  li[aria-selected='true'] {
    color: var(--main-color);
  }
  li:hover,
  li.active {
    background: var(--accent-soft);
  }
</style>
