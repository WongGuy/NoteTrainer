<script lang="ts">
  // Paste, type or drop iReal Pro charts here to add them.
  import { importCharts } from '../lib/charts.svelte';

  let { onError }: { /** What went wrong, or undefined once something was added. */ onError: (error?: string) => void } = $props();

  const LABEL = 'Paste iReal (irealb://...)';
  const LINK = /ireal(b|book):\/\//;

  /** A forum post's links are only in the HTML that is copied with it. */
  function onPaste(e: ClipboardEvent) {
    const data = e.clipboardData;
    if (!data) return;
    e.preventDefault();
    const text = data.getData('text/plain');
    onError(importCharts(LINK.test(text) ? text : data.getData('text/html')));
  }

  function onInput(e: Event & { currentTarget: HTMLInputElement }) {
    // Dropped or typed: read it once it holds a link.
    if (!LINK.test(e.currentTarget.value)) return;
    onError(importCharts(e.currentTarget.value));
    e.currentTarget.value = '';
  }
</script>

<input type="text" value="" placeholder={LABEL} aria-label={LABEL} onpaste={onPaste} oninput={onInput} />

<style>
  input {
    width: 17.5rem;
  }
</style>
