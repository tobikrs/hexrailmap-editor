<!-- Version of the running app, with what changed in it once it is a release. -->
<script lang="ts">
  import { VERSION } from './version.ts';
</script>

<span data-testid="version">
  {VERSION.label}{#if VERSION.changes}, <a href={VERSION.changes} target="_blank" rel="noopener noreferrer">Änderungen in dieser Version</a>{/if}
</span>

<style>
  a {
    color: inherit;
  }
</style>
