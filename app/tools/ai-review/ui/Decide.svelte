<script lang="ts">
  // The text, what is wrong with it if anything, its choices, and the code it is in.
  import { ai } from '../../../shared/ai';
  import { partsOf, type Item } from '../types';
  import { decide, decisions, move, nextUndecided, setSame, st, twinsOf } from './state.svelte';

  let { item }: { item: Item } = $props();

  let decision = $derived(decisions.get(item.id));
  let twins = $derived(twinsOf(item));
  let values = $derived((item.parts ?? []).flatMap((p) => ('name' in p ? [p] : [])));

  let field = $state<HTMLTextAreaElement>();
  // svelte-ignore state_referenced_locally
  let draft = $state(decisions.get(item.id)?.text ?? item.text);
  let unknown = $derived(
    partsOf(draft, item) ? '' : (draft.match(/\{[^{}]*\}/g) ?? []).find((n) => !values.some((v) => `{${v.name}}` === n)),
  );

  let suggestion = $derived(item.concern?.suggestion && partsOf(item.concern.suggestion, item) ? item.concern.suggestion : null);
  let suggested = $derived(suggestion != null && decision?.text === suggestion);

  type Choice = 'suggestion' | 'accept' | 'remove' | 'rewrite';
  let choices = $derived<[Choice, string, string][]>([
    ...(suggestion ? [['suggestion', ai('Use Suggestion'), 'S'] as [Choice, string, string]] : []),
    item.concern ? ['accept', ai('Keep'), 'K'] : ['accept', ai('Accept'), 'A'],
    ['remove', ai('Remove'), 'R'],
    ['rewrite', ai('Rewrite'), 'W'],
  ]);
  const isPressed = (c: Choice) => (c === 'suggestion' ? suggested : decision?.action === c && !(c === 'rewrite' && suggested));

  function choose(action: Choice) {
    if (action === 'suggestion') {
      // Stays on this text, so the preview can show it.
      draft = suggested ? item.text : suggestion!;
      typed();
      return;
    }
    if (action === 'rewrite') {
      if (!item.parts) return;
      field?.focus();
      field?.select();
      return;
    }
    if (decision?.action === action) return decide(item, null);
    decide(item, action);
    draft = item.text;
    nextUndecided();
  }

  /** Any other wording is a rewrite; the wording there now, or none, is no decision. */
  function typed() {
    draft = draft.replaceAll('\n', ' ');
    if (draft.trim() && draft !== item.text && !unknown) decide(item, 'rewrite', draft);
    else if (decision?.action === 'rewrite') decide(item, null);
  }

  function fieldKey(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      if (decision?.action !== 'rewrite') return;
      field?.blur();
      nextUndecided();
    } else if (e.key === 'Escape') field?.blur();
  }

  function onKey(e: KeyboardEvent) {
    if (e.metaKey || e.ctrlKey || e.altKey || (e.target instanceof Element && e.target.closest('input:not([type=checkbox]), textarea, select'))) return;
    const keys: Record<string, () => void> = {
      ...Object.fromEntries(choices.map(([c, , key]) => [key.toLowerCase(), () => choose(c)])),
      ArrowDown: () => move(1),
      ArrowUp: () => move(-1),
    };
    const run = keys[e.key];
    if (!run) return;
    e.preventDefault();
    run();
  }

  const openCode = () => void fetch(`/__open-in-editor?file=${encodeURIComponent(`../${item.file}:${item.line}`)}`);
</script>

<svelte:window onkeydown={onKey} />

<div class="decide" class:tall={item.concern}>
  <div class="main">
    {#if item.concern}
      <dl class="concern">
        <dt>{ai('Problem')}</dt><dd>{item.concern.problem}</dd>
        {#if suggestion}<dt>{ai('Suggestion')}</dt><dd>{suggestion}</dd>{/if}
      </dl>
    {/if}
    <textarea
      bind:this={field}
      bind:value={draft}
      aria-label={ai('Text')}
      rows={Math.min(4, Math.ceil(draft.length / 80))}
      disabled={!item.parts}
      oninput={typed}
      onkeydown={fieldKey}
    ></textarea>
    {#if unknown}<p class="error" role="alert">{ai(`No value named ${unknown}.`)}</p>{/if}
    {#if values.length}
      <dl>
        {#each values as v}<dt><code>{`{${v.name}}`}</code></dt><dd><code>{v.code}</code></dd>{/each}
      </dl>
    {/if}
    <div class="choices">
      {#each choices as [action, label, key] (action)}
        <button
          class={action}
          aria-pressed={isPressed(action)}
          disabled={action === 'rewrite' && !item.parts}
          onclick={() => choose(action)}
        >
          <span>{label}</span><small aria-hidden="true">{key}</small>
        </button>
      {/each}
      {#if twins.length}
        <label><input type="checkbox" checked={st.same} onchange={(e) => setSame(e.currentTarget.checked)} />{ai(`Same text ×${twins.length + 1}`)}</label>
      {/if}
    </div>
  </div>
  <div class="source">
    <button class="file" onclick={openCode} aria-label={ai('Open in editor')}><code>{item.file}:{item.line}</code></button>
    <pre>{#each item.context.lines as line, i}<span class:at={i === item.context.at}><i>{item.context.from + i}</i>{line}
</span>{/each}</pre>
  </div>
</div>

<style>
  .decide {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 1rem;
    /* The same for every text, so the preview above keeps its size. */
    height: 13.5rem;
  }
  .tall {
    height: 18rem;
  }
  .tall pre {
    max-height: 15rem;
  }
  .concern {
    padding: 0.5rem 0.7rem;
    border-left: 3px solid var(--concern);
    border-radius: 6px;
    background: var(--panel);
  }
  .concern dd {
    color: var(--ink);
  }
  .main {
    display: grid;
    align-content: start;
    gap: 0.6rem;
    overflow-y: auto;
    /* Room for the focus outline. */
    margin: -3px;
    padding: 3px;
  }
  textarea {
    width: 100%;
    resize: vertical;
    font-size: 16px;
  }
  .choices {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  .choices button {
    display: grid;
    justify-items: center;
    min-width: 6.5rem;
    padding-block: 0.45rem;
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
  .rewrite,
  .choices .suggestion {
    --c: var(--rewrite);
  }
  label {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    margin-left: 0.5rem;
  }
  dl {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 0.1rem 0.75rem;
    margin: 0;
    color: var(--ink-2);
  }
  dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .error {
    margin: 0;
    color: var(--remove);
  }
  .source {
    min-width: 0;
  }
  .file {
    padding: 0;
    border: 0;
    background: none;
    color: var(--ink-2);
  }
  .file:hover {
    text-decoration: underline;
  }
  pre {
    margin: 0.3rem 0 0;
    max-height: 10.5rem;
    overflow: auto;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--panel);
  }
  pre span {
    display: block;
    width: max-content;
    min-width: 100%;
    height: 1.5em;
    padding-right: 0.6rem;
    color: var(--ink-2);
  }
  pre i {
    display: inline-block;
    width: 3.2em;
    padding-right: 0.8em;
    text-align: right;
    font-style: normal;
    opacity: 0.6;
  }
  pre .at {
    color: var(--ink);
    background: color-mix(in srgb, var(--here) 16%, transparent);
  }
</style>
