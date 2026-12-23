<script lang="ts">
  import Icon from '../Icon.svelte';
  import { LAYOUTS } from '../layouts/index.ts';
  import type { Shell } from '../shell.ts';

  let { shell, class: look = 'quiet icon' }: { shell: Shell; class?: string } = $props();

  const GAP = 8;
  let trigger: HTMLButtonElement;
  let panel: HTMLDivElement;
  let position = $state({ left: 0, top: 0 });

  // Beim Wechsel entsteht die ganze Oberfläche neu; die Auswahl geht dann gleich wieder auf.
  $effect(() => {
    if (!shell.choosing) return;
    panel.showPopover();
    const from = trigger.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = panel;
    const below = from.bottom + GAP;
    position = {
      left: Math.max(GAP, Math.min(from.left, innerWidth - width - GAP)),
      top: below + height <= innerHeight ? below : Math.max(GAP, from.top - GAP - height),
    };
    panel.querySelector<HTMLElement>('[aria-checked=true]')?.focus();
  });

  function onkeydown(event: KeyboardEvent): void {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    const at = LAYOUTS.findIndex((l) => l.id === shell.layout);
    shell.switchTo(LAYOUTS.at((at + step) % LAYOUTS.length)!.id);
  }
</script>

<button
  bind:this={trigger}
  type="button"
  class="{look} switcher"
  title="Oberfläche wechseln, der Plan bleibt"
  aria-haspopup="true"
  aria-expanded={shell.choosing}
  onpointerdown={(e) => {
    // Sonst schließt das Klicken die Auswahl und öffnet sie sofort wieder.
    if (shell.choosing) e.preventDefault();
  }}
  onclick={() => (shell.choosing ? panel.hidePopover() : (shell.choosing = true))}
>
  <Icon name="layout" />
  <span class="label">Oberfläche</span>
</button>

<div
  bind:this={panel}
  popover="manual"
  class="layouts"
  role="radiogroup"
  tabindex="-1"
  aria-label="Oberfläche"
  style:left="{position.left}px"
  style:top="{position.top}px"
  {onkeydown}
  ontoggle={(e) => {
    if (e.newState === 'closed' && panel?.isConnected) shell.choosing = false;
  }}
>
  <p>Oberfläche</p>
  {#each LAYOUTS as { id, name, idea } (id)}
    <button
      type="button"
      class="quiet"
      role="radio"
      aria-checked={shell.layout === id}
      tabindex={shell.layout === id ? 0 : -1}
      onclick={() => shell.switchTo(id)}
    >
      <span class="mark {id}" aria-hidden="true"><i></i></span>
      <span><b>{name}</b><small>{idea}</small></span>
    </button>
  {/each}
</div>

<svelte:window
  onpointerdown={(e) => {
    if (!shell.choosing || !(e.target instanceof Node)) return;
    if (!panel.contains(e.target) && !trigger.contains(e.target)) panel.hidePopover();
  }}
  onkeydown={(e) => {
    if (!shell.choosing || e.key !== 'Escape') return;
    panel.hidePopover();
    trigger.focus();
  }}
/>

<style>
  .layouts {
    position: fixed;
    inset: auto;
    width: 20rem;
    margin: 0;
    padding: var(--s2);
    border: 1px solid var(--line);
    border-radius: var(--radius-panel, var(--radius));
    background: var(--paper);
    color: var(--ink);
    box-shadow: 0 1rem 3rem rgb(20 25 40 / 0.18);
  }
  p {
    padding: var(--s1) var(--s2) var(--s2);
    font-size: var(--text-s);
    color: var(--muted);
  }
  .layouts button {
    justify-content: flex-start;
    gap: var(--s3);
    width: 100%;
    min-height: 3.25rem;
    padding: var(--s1) var(--s2);
    text-align: left;
    white-space: normal;
  }
  .layouts button[aria-checked='true'] {
    background: var(--hover);
  }
  .layouts button:focus-visible {
    outline-offset: -2px;
  }
  .layouts b,
  .layouts small {
    display: block;
    line-height: 1.3;
  }
  /* Kleine Skizze: Karte weiß, Bedienung farbig, dort wo sie sitzt. */
  .mark {
    position: relative;
    flex: none;
    width: 2.75rem;
    height: 1.875rem;
    overflow: hidden;
    border: 1px solid var(--line-strong);
    border-radius: 4px;
    background: #e3e6e8;
  }
  .mark::before {
    content: '';
    position: absolute;
    inset: 5px 5px 5px 11px;
    background: #ffffff;
  }
  .mark i {
    position: absolute;
    inset: 0 auto 0 0;
    width: 7px;
    background: #d4370f;
  }
  .mark.a {
    background: linear-gradient(120deg, #c9d9ff, #ecd2fb 55%, #ffd9c7);
  }
  .mark.a::before {
    inset: 3px 7px 8px;
  }
  .mark.a i {
    inset: auto 10px 2px;
    width: auto;
    height: 5px;
    border-radius: 3px;
    background: #5b45e8;
  }
  .mark.b {
    background: #c4ecd9;
  }
  .mark.b::before {
    inset: 4px 9px;
  }
  .mark.b i {
    inset: 5px auto auto 2px;
    width: 5px;
    height: 5px;
    border-radius: 2px;
    background: #0a7a5c;
    box-shadow:
      2px 6px #0a7a5c,
      0 12px #0a7a5c,
      33px 0 #cf7a2e,
      31px 6px #4ba3e0,
      33px 12px #cf7a2e;
  }
  .mark.c {
    background: #f1f1ec;
  }
  .mark.c::before {
    inset: 11px 7px 3px;
  }
  .mark.c i {
    inset: 0 0 auto;
    width: auto;
    height: 9px;
    background: linear-gradient(#111, #111) 0 50% / 100% 2px no-repeat #ffd800;
  }
  .mark.d {
    background: #ffffff;
  }
  .mark.d::before {
    inset: 0 0 0 14px;
    background: #ececf0;
  }
  .mark.d i {
    inset: auto auto 3px 2px;
    width: 10px;
    height: 6px;
    border-radius: 2px;
    background: linear-gradient(90deg, #2f8fe0, #c026a8, #f0933a);
  }
</style>
