<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from './Icon.svelte';

  interface Props {
    title: string;
    width?: string;
    onclose: () => void;
    children: Snippet;
    /** Stays below the scrolling content; the focus does not start here. */
    footer?: Snippet;
  }
  let { title, width = '26rem', onclose, children, footer }: Props = $props();

  let dialog: HTMLDialogElement;
  let body: HTMLDivElement;
  let closeButton: HTMLButtonElement;
  /** Closes the dialog the native way, so that the focus returns to where it was. */
  export const close = (): void => dialog.close();
  $effect(() => {
    dialog.showModal();
    // If the content has to scroll, the scrolling area would otherwise get the focus.
    // `data-focus` names the control to start on where the first one would be the wrong one.
    const first =
      body.querySelector<HTMLElement>('[data-focus]') ??
      body.querySelector<HTMLElement>(':is(input, select, button):not(:disabled)');
    (first ?? closeButton).focus();
  });
</script>

<!-- “Schließen” (close) comes last, so that the tab key starts in the content. -->
<dialog bind:this={dialog} style:width {onclose} aria-label={title}>
  <h2>{title}</h2>
  <div class="body" bind:this={body}>{@render children()}</div>
  {#if footer}<footer>{@render footer()}</footer>{/if}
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
    border: 0;
    border-radius: 22px;
    background: var(--bar);
    color: var(--ink);
    box-shadow: 0 40px 100px -10px rgb(22 22 26 / 0.45);
    animation: arrive 0.3s cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  @keyframes arrive {
    from {
      opacity: 0;
      transform: translateY(24px);
    }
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
    font-family: var(--font-voice);
    font-size: 1.5rem;
    font-weight: 400;
    line-height: 1.2;
  }
  .body {
    min-height: 0;
    padding: 0 var(--s5) var(--s5);
    overflow-y: auto;
  }
  footer {
    flex: none;
    padding: var(--s3) var(--s5);
    border-top: 1px solid var(--line);
  }
  dialog > button {
    position: absolute;
    top: var(--s3);
    right: var(--s3);
  }
</style>
