<script lang="ts">
  /** Horizontal level meter, -80..0 dBFS, with an optional gate marker. */
  let { levelDb, gateDb = null, width = 160 }: { levelDb: number; gateDb?: number | null; /** Pixels, or any CSS width. */ width?: number | string } =
    $props();
  const pos = (db: number) => Math.max(0, Math.min(1, (db + 80) / 80));
</script>

<div class="meter" style:width={typeof width === 'number' ? `${width}px` : width} role="meter" aria-label="Input level" aria-valuemin={-80}
  aria-valuemax={0} aria-valuenow={Math.round(levelDb)}>
  <div class="fill" class:hot={levelDb > -3} class:closed={gateDb != null && levelDb < gateDb} style:width={`${pos(levelDb) * 100}%`}></div>
  {#if gateDb != null}
    <div class="gate" style:left={`${pos(gateDb) * 100}%`} title={`Noise gate ${gateDb} dBFS`}></div>
  {/if}
</div>

<style>
  .meter {
    position: relative;
    height: 8px;
    border-radius: 4px;
    background: var(--surface-3);
    overflow: hidden;
    flex: none;
  }
  .fill {
    height: 100%;
    background: var(--accent);
    border-radius: 4px;
    transition: width 50ms linear;
  }
  .fill.closed {
    background: var(--ink-3);
  }
  .fill.hot {
    background: var(--bad);
  }
  .gate {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    background: var(--warn);
  }
</style>
