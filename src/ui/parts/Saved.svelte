<script lang="ts">
  import type { Shell } from '../shell.ts';

  let { shell }: { shell: Shell } = $props();
</script>

<span class={{ saved: true, failed: shell.saved.failed }} data-testid="sicherung">{shell.saved.text}</span>

<style>
  .failed {
    color: var(--error);
  }
</style>
