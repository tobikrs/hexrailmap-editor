<!-- The one way into the report window, with the same words everywhere. -->
<script lang="ts">
  import { reporting, type ReportRequest } from './reporting.svelte.ts';

  let { request = {}, quiet = false }: { request?: ReportRequest; quiet?: boolean } = $props();
</script>

<button type="button" class={{ quiet }} onclick={() => reporting.open(request)}>Fehler oder Wunsch melden</button>

<style>
  button.quiet {
    text-decoration: underline;
  }
</style>
