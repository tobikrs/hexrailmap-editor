<script lang="ts">
  import { setTitle } from '../../core/commands.ts';
  import type { Shell } from '../shell.ts';

  let { shell }: { shell: Shell } = $props();
</script>

<!-- Sieht wie eine Überschrift aus und wird erst beim Zeigen zum Feld. -->
<input
  type="text"
  class="title"
  aria-label="Titel des Plans"
  title="Titel des Plans, steht auch auf dem Ausdruck"
  placeholder="Plan ohne Titel"
  maxlength="60"
  autocomplete="off"
  disabled={shell.starting}
  value={shell.editor.plan.title}
  onchange={(e) => shell.editor.run(setTitle(e.currentTarget.value.trim()))}
  onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
/>

<style>
  .title:where(:not(:focus)) {
    border-color: transparent;
    background: none;
    text-overflow: ellipsis;
  }
  .title:where(:hover:not(:disabled, :focus)) {
    border-color: var(--line);
    background: var(--paper);
  }
  .title:where(:focus) {
    border-color: var(--line-strong);
    background: var(--paper);
  }
</style>
