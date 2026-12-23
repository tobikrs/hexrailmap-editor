<script lang="ts">
  import Icon from '../Icon.svelte';
  import type { Shell } from '../shell.ts';

  let { shell }: { shell: Shell } = $props();
</script>

<div class="zoom" role="group" aria-label="Zoom">
  <button type="button" class="quiet icon" aria-label="Verkleinern" title="Verkleinern (−)" onclick={() => shell.zoomBy(0.8)}
    ><Icon name="minus" /></button
  >
  <output class="tabular" title="100 % entspricht der gedruckten Größe">{Math.round(shell.zoom * 100)} %</output>
  <button type="button" class="quiet icon" aria-label="Vergrößern" title="Vergrößern (+)" onclick={() => shell.zoomBy(1.25)}
    ><Icon name="plus" /></button
  >
  <button type="button" class="quiet icon" aria-label="Ganzen Plan zeigen" title="Ganzen Plan zeigen (0)" onclick={() => shell.fit()}
    ><Icon name="fit" /></button
  >
</div>

<style>
  .zoom {
    display: flex;
    align-items: center;
  }
  output {
    min-width: 2.75rem;
    text-align: center;
  }
</style>
