<script lang="ts">
  import { ai } from '../../../shared/ai';
  import { show, st, type View } from './state.svelte';

  const VIEWS: [View, string][] = [
    ['texts', ai('Texts')],
    ['shapes', ai('Shapes')],
  ];
</script>

<div class="filters" role="group" aria-label={ai('View')}>
  {#each VIEWS as [id, label] (id)}<button aria-pressed={st.view === id} onclick={() => show(id)}>{label}</button>{/each}
</div>
