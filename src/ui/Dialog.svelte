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
  $effect(() => dialog.showModal());
</script>

<dialog bind:this={dialog} style:width {onclose} aria-label={title}>
  <header>
    <h2>{title}</h2>
    <button type="button" class="icon" aria-label="Schließen" onclick={() => dialog.close()}>
      <Icon name="close" />
    </button>
  </header>
  {@render children()}
</dialog>

<style>
  dialog {
    max-width: calc(100vw - 2rem);
    max-height: calc(100vh - 2rem);
    padding: 0;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--panel);
    color: var(--ink);
    box-shadow: 0 12px 40px rgb(35 32 27 / 0.3);
  }
  dialog::backdrop {
    background: rgb(35 32 27 / 0.35);
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.8rem 0.8rem 0 1.2rem;
  }
  h2 {
    margin: 0;
    font-size: 1.2rem;
  }
  .icon {
    display: flex;
    padding: 0.3rem;
    border: 0;
    background: none;
  }
</style>
