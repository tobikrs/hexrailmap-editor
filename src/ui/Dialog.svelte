<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from './Icon.svelte';

  interface Props {
    title: string;
    width?: string;
    onclose: () => void;
    children: Snippet;
  }
  let { title, width = '26rem', onclose, children }: Props = $props();

  let dialog: HTMLDialogElement;
  let body: HTMLDivElement;
  let closeButton: HTMLButtonElement;
  $effect(() => {
    dialog.showModal();
    // Muss der Inhalt rollen, bekäme sonst der rollende Bereich den Fokus.
    const first = body.querySelector<HTMLElement>(':is(input, select, button):not(:disabled)');
    (first ?? closeButton).focus();
  });
</script>

<!-- „Schließen“ steht zuletzt, damit die Tabulatortaste im Inhalt beginnt. -->
<dialog bind:this={dialog} style:width {onclose} aria-label={title}>
  <h2>{title}</h2>
  <div class="body" bind:this={body}>{@render children()}</div>
  <button
    bind:this={closeButton}
    type="button"
    class="quiet icon"
    aria-label="Schließen"
    title="Schließen (Escape)"
    onclick={() => dialog.close()}
  >
    <Icon name="close" />
  </button>
</dialog>

<style>
  dialog {
    max-width: calc(100vw - 2 * var(--s4));
    max-height: calc(100vh - 2 * var(--s4));
    padding: 0;
    border: 1px solid var(--line-strong);
    border-radius: var(--radius);
    background: var(--bar);
    color: var(--ink);
  }
  dialog[open] {
    display: flex;
    flex-direction: column;
  }
  dialog::backdrop {
    background: var(--shade);
  }
  h2 {
    flex: none;
    padding: var(--s4) 3.5rem var(--s3) var(--s5);
    font-size: var(--text-l);
    line-height: 1.2;
  }
  .body {
    min-height: 0;
    padding: 0 var(--s5) var(--s5);
    overflow-y: auto;
  }
  button {
    position: absolute;
    top: var(--s3);
    right: var(--s3);
  }
</style>
