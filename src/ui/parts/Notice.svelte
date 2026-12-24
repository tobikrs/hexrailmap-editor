<script lang="ts">
  import Icon from '../Icon.svelte';
  import ReportButton from '../ReportButton.svelte';
  import type { Shell } from '../shell.ts';

  let { shell }: { shell: Shell } = $props();
  const message = $derived(shell.editor.message);
</script>

{#if message}
  <div class="message {message.kind}" role={message.kind === 'error' ? 'alert' : 'status'}>
    {#if message.kind === 'error'}<Icon name="error" />{/if}
    <!-- No space around the text: it is the message and nothing else. -->
    <span>{message.text}{#if message.detail !== undefined}{' '}<ReportButton
          quiet
          request={{ error: `${message.text}\n${message.detail}` }}
        />{/if}</span>
    <button
      type="button"
      class="quiet icon"
      aria-label="Meldung schließen"
      title="Meldung schließen (Escape)"
      onclick={() => shell.editor.dismissMessage()}><Icon name="close" /></button
    >
  </div>
{/if}
{#if shell.dropping}<div class="drop">Plandatei hier ablegen</div>{/if}

<style>
  .message {
    position: absolute;
    z-index: 3;
    bottom: var(--s4);
    left: 50%;
    display: flex;
    align-items: center;
    gap: var(--s2);
    width: max-content;
    max-width: min(36rem, calc(100% - 2 * var(--s4)));
    padding: var(--s1) var(--s1) var(--s1) var(--s3);
    border: 1px solid var(--ink);
    border-radius: var(--radius);
    background: var(--ink);
    color: var(--paper);
    transform: translateX(-50%);
  }
  .message span :global(button) {
    min-height: 0;
    padding: 0;
  }
  .message.error span :global(button:hover) {
    background: none;
  }
  .message > button:hover {
    color: var(--ink);
  }
  .message :focus-visible {
    outline-color: currentColor;
    outline-offset: -2px;
  }
  .message.error {
    border-color: var(--error);
    background: var(--paper);
    color: var(--ink);
  }
  .message.error > :global(svg) {
    color: var(--error);
  }
  .drop {
    position: absolute;
    z-index: 4;
    inset: var(--s4);
    display: grid;
    place-items: center;
    border: 2px dashed var(--line-strong);
    border-radius: var(--radius);
    background: var(--veil);
    font-size: var(--text-l);
    pointer-events: none;
  }
</style>
