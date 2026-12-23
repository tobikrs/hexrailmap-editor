<script lang="ts">
  import type { Shell } from '../shell.ts';

  let { shell }: { shell: Shell } = $props();
</script>

{#if shell.editor.plan.geo}
  <label title="Lässt die echte Karte durch den Plan scheinen">
    Echte Karte
    <input type="range" min="0" max="1" step="0.05" bind:value={shell.editor.mapOpacity} />
  </label>
{/if}

<style>
  label {
    display: flex;
    align-items: center;
    gap: var(--s2);
    white-space: nowrap;
  }
  input {
    width: 7rem;
  }
</style>
