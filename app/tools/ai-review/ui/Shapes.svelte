<script lang="ts">
  // Every chord shape Claude wrote, as diagrams side by side, each to accept or remove.
  import { onMount } from 'svelte';
  import { ai } from '../../../shared/ai';
  import { chordName } from '../../../shared/chordShapes';
  import { asShown } from '../../../shared/theory';
  import ChordBoard from '../../../web/src/components/ChordBoard.svelte';
  import type { ShapeAction } from '../types';
  import { applyShapes, fits, judge, loadShapes, sh, toNextUndecided, tuning, verdicts, type Card, type ShapeFilter } from './shapeState.svelte';
  import { st } from './state.svelte';
  import ViewSwitch from './ViewSwitch.svelte';

  const FILTERS: [ShapeFilter, string][] = [
    ['todo', ai('Undecided')],
    ['accept', ai('Accept')],
    ['remove', ai('Remove')],
    ['all', ai('All')],
  ];
  const ACTIONS: [ShapeAction, string, string][] = [
    ['accept', ai('Accept'), 'A'],
    ['remove', ai('Remove'), 'R'],
  ];

  let groups = $derived.by(() => {
    const out: { name: string; cards: Card[] }[] = [];
    for (const c of sh.cards) {
      if (!fits(c, sh.filter)) continue;
      const name = `C${c.voicing.shape.quality}`;
      if (out.at(-1)?.name !== name) out.push({ name, cards: [] });
      out.at(-1)!.cards.push(c);
    }
    return out;
  });

  let grid: HTMLElement;
  $effect(() => {
    void [sh.id, groups];
    grid?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  });

  /** The card one over, or the nearest one in the next row up or down. */
  function step(key: string) {
    const all = [...grid.querySelectorAll<HTMLElement>('[data-id]')];
    const at = all.findIndex((el) => el.dataset.id === sh.id);
    const here = all[at];
    let to = all[0];
    if (here && (key === 'ArrowLeft' || key === 'ArrowRight')) to = all[at + (key === 'ArrowRight' ? 1 : -1)];
    else if (here) {
      const down = key === 'ArrowDown';
      const past = all.filter((el) => (down ? el.offsetTop > here.offsetTop : el.offsetTop < here.offsetTop));
      const row = (down ? past[0] : past.at(-1))?.offsetTop;
      const off = (el: HTMLElement) => Math.abs(el.offsetLeft - here.offsetLeft);
      to = past.filter((el) => el.offsetTop === row).sort((a, b) => off(a) - off(b))[0];
    }
    if (to) sh.id = to.dataset.id!;
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const action = ACTIONS.find(([, , key]) => key.toLowerCase() === e.key.toLowerCase())?.[0];
    if (action) {
      // A card the filter hides can't be judged unseen.
      if (e.repeat || !groups.some((g) => g.cards.some((c) => c.id === sh.id))) return;
      judge(sh.id, action);
      if (verdicts.has(sh.id)) toNextUndecided();
    } else if (/^Arrow/.test(e.key)) step(e.key);
    else return;
    e.preventDefault();
  }

  onMount(() => void loadShapes().catch((e: Error) => (st.error = e.message)));
</script>

<svelte:window {onkeydown} />

<div class="page">
  <header>
    <ViewSwitch />
    <div class="filters" role="group" aria-label={ai('Show')}>
      {#each FILTERS as [id, label] (id)}
        <button aria-pressed={sh.filter === id} onclick={() => (sh.filter = id)}
          >{label} <span class="num">{sh.cards.filter((c) => fits(c, id)).length}</span></button
        >
      {/each}
    </div>
    <div class="status" role="status">
      {#if st.error}<span class="error">{st.error}</span>{/if}
      {#if sh.applied != null}<span>{ai(`${sh.applied} applied`)}</span>{/if}
    </div>
    <button class="primary" disabled={!verdicts.size || st.busy} onclick={applyShapes}>{verdicts.size ? ai(`Apply ${verdicts.size}`) : ai('Apply')}</button>
  </header>
  <main bind:this={grid}>
    {#each groups as g (g.name)}
      <h2>{g.name} <span class="num">{g.cards.length}</span></h2>
      <div class="grid">
        {#each g.cards as c (c.id)}
          {@const verdict = verdicts.get(c.id)}
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
          <article class={verdict} data-id={c.id} aria-current={c.id === sh.id ? 'true' : undefined} onclick={() => (sh.id = c.id)}>
            <div class="name"><b>{asShown(chordName(c.voicing))}</b><code>{c.frets}</code></div>
            <div class="board"><ChordBoard voicing={c.voicing} name={asShown(chordName(c.voicing))} {tuning} byFret reveal /></div>
            <div class="choices">
              {#each ACTIONS as [action, label, key] (action)}
                <button class={action} aria-pressed={verdict === action} onclick={() => judge(c.id, action)}
                  ><span>{label}</span><small aria-hidden="true">{key}</small></button
                >
              {/each}
            </div>
          </article>
        {/each}
      </div>
    {/each}
  </main>
</div>

<style>
  .page {
    display: flex;
    flex-direction: column;
    height: 100vh;
    /* The app's colors, for its chord diagram. */
    --surface-2: var(--panel);
    --text-color: var(--ink);
    --main-color: var(--rewrite);
    --bg-color: var(--panel);
    --sub-color: var(--ink-2);
    --faint-color: light-dark(#a9adb5, #6d727b);
  }
  header {
    flex-wrap: wrap;
    column-gap: 1.5rem;
    padding: 0.75rem 1rem;
    border-bottom: 1px solid var(--line);
  }
  main {
    /* Cards are placed from here (offsetTop). */
    position: relative;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 0 1rem 1rem;
  }
  h2 {
    position: sticky;
    top: 0;
    z-index: 1;
    margin: 0;
    padding: 0.7rem 0 0.4rem;
    background: var(--bg);
    font-size: 16px;
  }
  h2 .num {
    font-weight: 400;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(13.5rem, 1fr));
    gap: 0.75rem;
  }
  article {
    display: grid;
    gap: 0.4rem;
    padding: 0.6rem;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--panel);
    scroll-margin: 3rem 0 1rem;
  }
  article[aria-current] {
    box-shadow: 0 0 0 2px var(--here);
  }
  article.accept,
  article.remove {
    border-color: var(--c);
  }
  article.remove .board {
    opacity: 0.35;
  }
  .name {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
  }
  .name code {
    color: var(--ink-2);
  }
  .choices {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.4rem;
  }
  .choices button {
    display: flex;
    justify-content: center;
    align-items: baseline;
    gap: 0.4rem;
    font-weight: 600;
    color: var(--c);
  }
  .choices small {
    font-weight: 400;
    opacity: 0.75;
  }
  .choices button[aria-pressed='true'] {
    background: var(--c);
    border-color: var(--c);
    color: var(--panel);
  }
  .accept {
    --c: var(--accept);
  }
  .remove {
    --c: var(--remove);
  }
</style>
