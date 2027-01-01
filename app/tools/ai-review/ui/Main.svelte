<script lang="ts">
  import Review from './Review.svelte';
  import Shapes from './Shapes.svelte';
  import { fromHash, st } from './state.svelte';
</script>

<svelte:window onhashchange={fromHash} />

{#if st.view === 'shapes'}<Shapes />{:else}<Review />{/if}
