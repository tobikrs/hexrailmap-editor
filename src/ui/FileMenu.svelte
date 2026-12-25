<script lang="ts">
  import Icon from './Icon.svelte';

  interface Entry {
    label: string;
    keys?: string;
    /** Set for a switch. */
    checked?: boolean;
    run: () => void;
  }
  let { entries }: { entries: Entry[] } = $props();

  let open = $state(false);
  let box: HTMLDivElement;
  let trigger: HTMLButtonElement;

  const items = () => [...box.querySelectorAll<HTMLElement>('[role^=menuitem]')];

  function show(): void {
    open = true;
    queueMicrotask(() => requestAnimationFrame(() => items()[0]?.focus()));
  }

  function onkeydown(event: KeyboardEvent): void {
    if (!open) {
      if (event.key !== 'ArrowDown') return;
      show();
    } else if (event.key === 'Escape') {
      open = false;
      trigger.focus();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const all = items();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const at = all.indexOf(document.activeElement as HTMLElement);
      all.at((at + step) % all.length)?.focus();
    } else return;
    event.preventDefault();
    // Otherwise the arrow keys move the map too.
    event.stopPropagation();
  }
</script>

<svelte:window onpointerdown={(e) => open && !box.contains(e.target as Node) && (open = false)} />

<div
  class="menu"
  role="presentation"
  bind:this={box}
  {onkeydown}
  onfocusout={(e) => {
    if (e.relatedTarget && !box.contains(e.relatedTarget as Node)) open = false;
  }}
>
  <button
    bind:this={trigger}
    type="button"
    class="quiet"
    aria-haspopup="menu"
    aria-expanded={open}
    onclick={() => (open ? (open = false) : show())}
  >
    Datei <Icon name="down" />
  </button>
  {#if open}
    <div class="list" role="menu" aria-label="Datei">
      {#each entries as { label, keys, checked, run } (label)}
        <button
          type="button"
          class="quiet"
          role={checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
          aria-checked={checked}
          tabindex="-1"
          onclick={() => {
            open = false;
            run();
          }}
        >
          {label}
          {#if keys}<kbd>{keys}</kbd>{/if}
          {#if checked !== undefined}<kbd>{checked ? 'an' : 'aus'}</kbd>{/if}
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .menu {
    position: relative;
  }
  .menu > button {
    gap: 0;
    padding-right: var(--s1);
  }
  .list {
    position: absolute;
    z-index: 2;
    top: calc(100% + var(--s1));
    left: 0;
    display: grid;
    min-width: 15rem;
    padding: var(--s1);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius);
    background: var(--paper);
  }
  .list button {
    justify-content: space-between;
    padding: 0 var(--s2);
  }
  .list button:focus-visible {
    outline-offset: -2px;
  }
  kbd {
    font: inherit;
    font-size: var(--text-s);
    color: var(--muted);
  }
</style>
