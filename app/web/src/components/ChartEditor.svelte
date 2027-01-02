<script lang="ts">
  // Write or change a chart by picking: a bar on the sheet, then its chord's root and
  // quality below. The palette stays on screen while a long chart scrolls.
  import { ai } from '../../../shared/ai';
  import { onMount } from 'svelte';
  import { KEYS as SONG_KEYS, MAX_CHORDS, SECTION_NAMES, isBlank, keyName, refill, type Bar, type ChartChord } from '../../../shared/chart';
  import { asShown } from '../../../shared/theory';
  import { charts, closeDraft, draftChanged, saveDraft } from '../lib/charts.svelte';
  import ChartSheet from './ChartSheet.svelte';
  import PianoKeys from './PianoKeys.svelte';

  /** A row each: major, minor, dominant, altered; the last column is what is left. */
  const QUALITIES = [
    ['', '6', '69', 'maj7', 'maj9', 'maj7#11', 'add9', 'aug'],
    ['m', 'm6', 'm7', 'm9', 'm11', 'm7b5', 'm(maj7)', 'dim'],
    ['7', '9', '13', '7sus', '9sus', '7#11', '7alt', 'dim7'],
    ['7b9', '7#9', '7b5', '7#5', '7b13', '13b9', '7b9sus', 'sus'],
  ].flat();
  const ENDINGS = [1, 2, 3];
  const KEYS = { root: ai('Root'), bass: ai('Bass Note') } as const;

  let draft = $derived(charts.draft!.chart);
  let at = $state({ bar: 0, chord: 0 });
  /** What the piano sets. */
  let keys = $state<keyof typeof KEYS>('root');
  let bar = $derived(draft.bars[at.bar]);
  let chord = $derived<ChartChord | undefined>(bar.same ? undefined : bar.chords[at.chord]);
  /** Other names a chart came with stay on offer. */
  let names = $derived([...SECTION_NAMES, ...(bar.section && !SECTION_NAMES.includes(bar.section) ? [bar.section] : [])]);
  let empty = $derived(!draft.bars.some((b) => b.chords.length));

  let error = $state<string>();
  let discarding = $state(false);
  let titleEl: HTMLInputElement;
  let below = $state(0);

  /** Bars and place before each change, newest last. */
  let past = $state.raw<{ bars: Bar[]; at: typeof at }[]>([]);

  function change(bars: Bar[], to = at) {
    past = [...past, { bars: $state.snapshot(draft.bars) as Bar[], at: { ...at } }];
    draft.bars = refill(bars);
    at = to;
  }

  function undo() {
    const last = past[past.length - 1];
    past = past.slice(0, -1);
    draft.bars = last.bars;
    at = last.at;
  }

  const setBar = (patch: Partial<Bar>, to = at) => change(draft.bars.map((b, i) => (i === at.bar ? { ...b, ...patch } : b)), to);

  function select(i: number, n?: number) {
    const b = draft.bars[i];
    at = { bar: i, chord: b.same ? 0 : (n ?? Math.max(0, b.chords.length - 1)) };
    keys = 'root';
  }

  /** Change the chord picked, or write it if there is none. */
  function setChord(patch: Partial<ChartChord>) {
    const chords = bar.same ? [] : [...bar.chords];
    const next = { root: 'C', quality: '', ...chord, ...patch };
    if (!next.bass) delete next.bass;
    chords[at.chord] = next;
    setBar({ chords, same: undefined, noChord: undefined });
  }

  function pickKey(note: string) {
    if (keys === 'root') setChord({ root: note });
    else setChord({ bass: chord?.bass === note ? undefined : note });
  }

  function deleteChord() {
    if (bar.same || bar.noChord) return setBar({ chords: [], same: undefined, noChord: undefined }, { ...at, chord: 0 });
    // On a new chord not written yet, only its place goes.
    if (!chord) at = { ...at, chord: Math.max(0, at.chord - 1) };
    else setBar({ chords: bar.chords.filter((_, i) => i !== at.chord) }, { ...at, chord: Math.max(0, at.chord - 1) });
  }

  function insertBar() {
    change([...draft.bars.slice(0, at.bar + 1), { chords: [] }, ...draft.bars.slice(at.bar + 1)], { bar: at.bar + 1, chord: 0 });
  }

  const deleteBar = () => change(draft.bars.filter((_, i) => i !== at.bar), { bar: Math.min(at.bar, draft.bars.length - 2), chord: 0 });

  function nextBar() {
    if (at.bar === draft.bars.length - 1) insertBar();
    else select(at.bar + 1);
    keys = 'root';
  }

  function cancel() {
    if (draftChanged()) discarding = true;
    else closeDraft();
  }

  function onKey(e: KeyboardEvent) {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step || e.altKey || e.ctrlKey || e.metaKey || (e.target as HTMLElement).closest('input, select')) return;
    e.preventDefault();
    if (draft.bars[at.bar + step]) select(at.bar + step);
  }

  onMount(() => {
    if (!draft.title && empty) titleEl.focus();
  });
</script>

<svelte:window onkeydown={onKey} />

<div class="editor" style:--below={`${below}px`}>
  <div class="line">
    <input type="text" class="title" bind:this={titleEl} bind:value={draft.title} placeholder={ai('Title')} aria-label={ai('Title')} />
    <input type="text" bind:value={draft.composer} placeholder={ai('Composer')} aria-label={ai('Composer')} />
    <select bind:value={draft.key} aria-label={ai('Key')}>
      <option value="">{ai('Key')}</option>
      <!-- Another spelling a chart came with stays on offer. -->
      {#each [...SONG_KEYS, ...(draft.key && !SONG_KEYS.includes(draft.key) ? [draft.key] : [])] as k (k)}<option value={k}>{asShown(keyName(k))}</option>{/each}
    </select>
    <span class="right">
      {#if discarding}
        <button class="danger" onclick={closeDraft}>{ai('Discard Changes')}</button>
        <button onclick={() => (discarding = false)}>{ai('Keep Editing')}</button>
      {:else}
        <button onclick={cancel}>{ai('Cancel')}</button>
        <button class="primary" disabled={empty} onclick={() => (error = saveDraft())}>{ai('Save Chart')}</button>
      {/if}
    </span>
  </div>
  {#if error}<p class="error" role="alert">{error}</p>{/if}

  <div class="line tools">
    <span class="group">
      <span class="lbl">{ai('Section')}</span>
      <span class="seg small" role="group" aria-label={ai('Section')}>
        {#each [undefined, ...names] as s}
          <button class:sel={bar.section === s} aria-pressed={bar.section === s} aria-label={s ?? ai('None')} onclick={() => setBar({ section: s })}>{s ?? '–'}</button>
        {/each}
      </span>
    </span>
    <span class="group">
      <span class="lbl">{ai('Repeat')}</span>
      <span class="picks row" role="group" aria-label={ai('Repeat')}>
        <button class:on={bar.repeatStart} aria-pressed={!!bar.repeatStart} aria-label={ai('Repeat start')} onclick={() => setBar({ repeatStart: !bar.repeatStart || undefined })}>|:</button>
        <button class:on={bar.repeatEnd} aria-pressed={!!bar.repeatEnd} aria-label={ai('Repeat end')} onclick={() => setBar({ repeatEnd: bar.repeatEnd ? undefined : 2 })}>:|</button>
      </span>
    </span>
    <span class="group">
      <span class="lbl">{ai('Ending')}</span>
      <span class="seg small" role="group" aria-label={ai('Ending')}>
        {#each [undefined, ...ENDINGS] as n}
          <button class:sel={bar.ending === n} aria-pressed={bar.ending === n} aria-label={n ? `${n}` : ai('None')} onclick={() => setBar({ ending: n })}>{n ? `${n}.` : '–'}</button>
        {/each}
      </span>
    </span>
    <span class="right">
      <button class="small" disabled={!past.length} onclick={undo}>{ai('Undo')}</button>
      <button class="small" onclick={insertBar}>{ai('Insert Bar')}</button>
      <button class="small" disabled={draft.bars.length < 2} onclick={deleteBar}>{ai('Delete Bar')}</button>
    </span>
  </div>

  <ChartSheet bars={draft.bars} selected={at} onSelect={select} />

  <div class="palette" bind:clientHeight={below}>
    <div class="keys">
      <span class="seg small" role="group" aria-label={ai('Piano sets')}>
        {#each Object.entries(KEYS) as [k, label]}
          <button class:sel={keys === k} aria-pressed={keys === k} disabled={k === 'bass' && !chord} onclick={() => (keys = k as keyof typeof KEYS)}>{label}</button>
        {/each}
      </span>
      <PianoKeys label={KEYS[keys]} on={[(keys === 'root' ? chord?.root : chord?.bass) ?? '']} onPick={pickKey} />
    </div>
    <div class="picks qualities" role="group" aria-label={ai('Quality')}>
      {#each QUALITIES as q}
        {@const on = chord?.quality === q}
        <button class:on aria-pressed={on} disabled={!chord} onclick={() => setChord({ quality: q })}>{asShown(q || 'maj')}</button>
      {/each}
    </div>
    <div class="line actions">
      <button disabled={!chord || bar.chords.length >= MAX_CHORDS} onclick={() => (at = { ...at, chord: bar.chords.length })}>{ai('Add Chord')}</button>
      <button disabled={isBlank(bar)} onclick={deleteChord}>{ai('Delete Chord')}</button>
      <button
        aria-label={ai('Repeat bar')}
        disabled={!draft.bars[at.bar - 1]?.chords.length}
        aria-pressed={bar.same === 1}
        onclick={() => setBar({ same: 1, noChord: undefined }, { ...at, chord: 0 })}>%</button
      >
      <button aria-pressed={!!bar.noChord} onclick={() => setBar({ chords: [], same: undefined, noChord: true }, { ...at, chord: 0 })}>N.C.</button>
      <button class="primary right" onclick={nextBar}>{ai('Next Bar')}</button>
    </div>
  </div>
</div>

<style>
  .editor {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }
  .editor > p {
    margin: 0;
  }
  .line {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .title {
    width: 20rem;
  }
  .right {
    margin-left: auto;
    display: flex;
    gap: 0.5rem;
  }
  .tools {
    column-gap: 1.6rem;
  }
  .group {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .lbl {
    font-size: 0.8rem;
    color: var(--ink-2);
  }
  .small {
    font-size: 0.8rem;
  }
  .picks.row {
    grid-auto-flow: column;
    padding: 0.2rem;
  }
  .picks.row button {
    font-size: 0.8rem;
    padding: 0.25em 0.7em;
  }
  .palette {
    position: sticky;
    bottom: 0;
    z-index: 1;
    display: grid;
    grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
    align-items: end;
    gap: 0.8rem 2rem;
    padding: 1rem 0;
    background: var(--page);
  }
  .keys {
    display: grid;
    gap: 0.5rem;
    justify-items: start;
  }
  .keys > :global(.piano) {
    width: 100%;
  }
  .qualities {
    grid-template-columns: repeat(8, 1fr);
  }
  .qualities button {
    padding-block: 0.45em;
  }
  .actions {
    grid-column: 1 / -1;
  }
  @media (max-width: 900px) {
    .palette {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  @media (max-width: 620px) {
    .qualities {
      grid-template-columns: repeat(8, auto);
    }
    .qualities button {
      padding-inline: 0;
      font-size: 0.7rem;
    }
  }
</style>
