<script lang="ts">
  // A chart as written: bars in rows, a new row for each section, with the chord
  // being played lit up.
  import { ai } from '../../../shared/ai';
  import type { Bar, Jump } from '../../../shared/chart';

  let {
    bars,
    current,
  }: {
    bars: readonly Bar[];
    /** The chord to play now, while a session runs. */
    current?: { bar: number; index: number };
  } = $props();

  function jumpText({ from, to }: Jump): string {
    const go = from === 'start' ? 'D.C.' : 'D.S.';
    if (!to) return go;
    return `${go} al ${to === 'fine' ? 'Fine' : to === 'coda' ? 'Coda' : `${to.ending}.`}`;
  }

  let segno = $derived(bars.some((b) => b.jump?.from === 'segno'));
  /** Coda signs mean something only when there is a jump to one. */
  let coda = $derived(bars.some((b) => b.jump?.to === 'coda'));
</script>

<div class="sheet">
  <ol aria-label={ai('Chart')}>
    {#each bars as b, i}
      <li class:row={b.section} class:now={current?.bar === i} class:double={b.double || i === bars.length - 1} class:open={b.repeatStart} class:close={b.repeatEnd}>
        <span class="marks">
          {#if b.section}<b>{b.section}</b>{/if}
          {#if b.ending}<span class="ending">{b.ending}.</span>{/if}
          {#if b.time && (i > 0 || b.time !== '4/4')}<span>{b.time}</span>{/if}
          {#if segno && b.segno}<span class="sign">𝄋</span>{/if}
          {#if coda && b.coda === 'before'}<span class="sign">𝄌</span>{/if}
          <span class="end">
            {#if coda && b.coda === 'after'}<span class="sign">𝄌</span>{/if}
            {#if b.fine}Fine{/if}
            {#if b.jump}{jumpText(b.jump)}{/if}
            {#if b.repeatEnd && b.repeatEnd > 2}{b.repeatEnd}×{/if}
          </span>
        </span>
        <span class="chords" class:many={b.chords.length > 3 && !b.same}>
          {#if b.noChord}N.C.
          {:else if b.same}<span class="same" class:lit={current?.bar === i}>{b.same === 1 ? '%' : '%%'}</span>
          {:else}
            {#each b.chords as c, n}
              <span class="chord" class:lit={current?.bar === i && current.index === n}
                >{c.root}<span class="q">{c.quality}</span>{#if c.bass}<span class="q">/{c.bass}</span>{/if}</span
              >
            {/each}
          {/if}
        </span>
      </li>
    {/each}
  </ol>
</div>

<style>
  .sheet {
    container-type: inline-size;
  }
  ol {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    row-gap: 0.5rem;
  }
  @container (min-width: 68rem) {
    ol {
      grid-template-columns: repeat(8, minmax(0, 1fr));
    }
  }
  .row {
    grid-column-start: 1;
  }
  .marks {
    display: flex;
    gap: 0.5em;
    height: 1.4em;
    font-size: 0.8rem;
    color: var(--ink-2);
    white-space: nowrap;
  }
  .marks .end {
    margin-left: auto;
    padding-right: 0.4em;
  }
  .sign {
    font-size: 1.4rem;
    line-height: 0.8;
  }
  .ending {
    flex: 1;
    border: solid var(--ink-3);
    border-width: 1px 0 0 1px;
    padding-left: 0.3em;
  }
  .chords {
    display: flex;
    align-items: center;
    gap: 0.2rem;
    height: 2.8rem;
    padding: 0 0.6rem;
    border-left: 2px solid var(--ink-3);
    font-size: 1.15rem;
    white-space: nowrap;
  }
  .many {
    font-size: 0.95rem;
  }
  .chord {
    flex: 1 0 auto;
    transition: color 0.125s;
  }
  .q {
    font-size: 0.72em;
  }
  .same {
    color: var(--ink-2);
  }
  .now .chords {
    background: var(--surface-2);
  }
  .lit {
    color: var(--main-color);
    font-weight: 700;
  }
  .double .chords {
    border-right: 2px solid var(--ink-3);
  }
  /* A repeat's two dots, inside a thicker line. */
  .open .chords {
    border-left-width: 4px;
  }
  .close .chords {
    border-right: 4px solid var(--ink-3);
  }
  .open .chords::before,
  .close .chords::after {
    content: ':';
    color: var(--ink-2);
    font-weight: 700;
  }
  .open .chords::before {
    margin: 0 0.1rem 0 -0.45rem;
  }
  .close .chords::after {
    margin: 0 -0.45rem 0 auto;
  }
</style>
