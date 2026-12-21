<script lang="ts">
  // The app itself, in a state that shows the text, with the text pointed out.
  import { ai } from '../../../shared/ai';
  import { sceneLabel } from '../preview/scenes';
  import type { Review, Shown } from '../preview/runtime';
  import type { Item } from '../types';
  import { changes, openScene, scenesOf, select, st } from './state.svelte';

  let { item }: { item: Item } = $props();

  /** The app is laid out this wide, then scaled to fit. */
  const WIDTH = 1280;
  const KINDS: Record<string, string> = { title: ai('Tooltip'), 'aria-label': ai('Screen reader'), placeholder: ai('Placeholder') };

  let frame: HTMLIFrameElement;
  let w = $state(WIDTH);
  let scale = $derived(Math.min(1, w / WIDTH));

  let scenes = $derived(scenesOf(item));
  /** The scene picked in the menu, for this text only. */
  let picked = $state<{ id: string; scene: string } | null>(null);
  let nth = $state(0);
  let shown = $state<Shown | null>(null);
  let loading = $state(false);

  let review: Review | null = null;
  /** What the frame holds: scene, text (error scenes show one each) and source version. */
  let held = $state('');
  const heldScene = () => held.split('|')[0];

  let scene = $derived(
    picked?.id === item.id && scenes.includes(picked.scene) ? picked.scene : scenes.includes(heldScene()) ? heldScene() : (scenes[0] ?? ''),
  );
  let want = $derived(scene && `${scene}|${scene.startsWith('error-') ? item.id : ''}|${st.version}`);

  $effect(() => {
    void item.id;
    nth = 0;
  });

  $effect(() => {
    if (!want || want === held) return;
    const [s, text] = want.split('|');
    const target = want;
    loading = true;
    review = null;
    void openScene(frame, s, text).then((r) => {
      if (target !== want) return;
      r.onPick((id) => {
        select(id);
        window.focus();
      });
      // Handled by the page's own key listener, as if typed there.
      r.onKey((e) => {
        if (!window.dispatchEvent(new KeyboardEvent('keydown', { key: e.key, metaKey: e.metaKey, ctrlKey: e.ctrlKey, altKey: e.altKey, cancelable: true }))) e.preventDefault();
      });
      review = r;
      held = target;
      loading = false;
    });
  });

  $effect(() => {
    const map = changes();
    if (held !== want || !review) return;
    review.setChanges(map);
    shown = review.show(item.id, nth);
  });
</script>

<div class="bar">
  {#if scenes.length > 1}
    <select aria-label={ai('Shown in')} value={scene} onchange={(e) => (picked = { id: item.id, scene: e.currentTarget.value })}>
      {#each scenes as s}<option value={s}>{sceneLabel(s)}</option>{/each}
    </select>
  {:else if scene}
    <span>{sceneLabel(scene)}</span>
  {/if}
  {#if scene && shown && !loading}
    {#if shown.of > 1}
      <span class="steps">
        <button aria-label={ai('Previous place')} onclick={() => nth--}>‹</button>
        <span class="num">{shown.at + 1} / {shown.of}</span>
        <button aria-label={ai('Next place')} onclick={() => nth++}>›</button>
      </span>
    {/if}
    {#if shown.attr}<span class="kind">{KINDS[shown.attr] ?? shown.attr}</span>{/if}
  {/if}
</div>
<div class="view" bind:clientWidth={w}>
  <iframe
    bind:this={frame}
    title={ai('Preview')}
    class:off={!scene}
    style:width="{WIDTH}px"
    style:height="{100 / scale}%"
    style:transform="scale({scale})"
  ></iframe>
  {#if !scene}
    <p>{st.scanning ? ai('Finding text…') : ai('Not shown in app')}</p>
  {/if}
</div>

<style>
  .bar {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-height: 2.2rem;
  }
  .steps {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }
  .num {
    font-variant-numeric: tabular-nums;
  }
  .kind {
    padding: 0.1rem 0.5rem;
    border-radius: 99px;
    background: var(--here);
    color: #fff;
    font-size: 12px;
  }
  .view {
    position: relative;
    flex: 1;
    min-height: 0;
    /* Not hidden: the preview scrolling to a text would scroll this too. */
    overflow: clip;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--panel);
  }
  iframe {
    display: block;
    border: 0;
    transform-origin: 0 0;
  }
  .off {
    visibility: hidden;
  }
  p {
    position: absolute;
    inset: 0;
    display: grid;
    place-content: center;
    margin: 0;
    color: var(--ink-2);
  }
</style>
