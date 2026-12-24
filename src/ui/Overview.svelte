<script lang="ts">
  import { untrack } from 'svelte';
  import atlasUrl from 'world-atlas/countries-110m.json?url';
  import type { Frame } from '../geo/mercator.ts';
  import { COLOR_STYLE } from '../render/style.ts';
  import { outlinePath, overviewOf, WORLD } from '../geo/overview.ts';
  import Icon from './Icon.svelte';

  /** Where the frame lies in the wider world. It only shows; the search is there for jumping. */
  let { frame, open = $bindable() }: { frame: Frame; open: boolean } = $props();

  const SIZE = { width: 190, height: 128 };
  let path = $state.raw('');
  const shown = $derived(overviewOf(frame, SIZE));

  // Loaded on first opening; without it the card simply stays empty.
  $effect(() => {
    if (!open || untrack(() => path)) return;
    fetch(atlasUrl)
      .then((response) => response.json())
      .then((atlas) => (path = outlinePath(atlas)))
      .catch((reason: unknown) => console.warn('Übersichtskarte fehlt', reason));
  });
</script>

{#if open}
  <figure aria-label="Übersichtskarte" data-testid="uebersicht">
    <svg
      width={SIZE.width}
      height={SIZE.height}
      viewBox="{shown.view.x} {shown.view.y} {shown.view.width} {shown.view.height}"
      role="img"
      aria-label="Lage des Ausschnitts"
    >
      <!-- Once more on each side, for windows across the date line. -->
      {#each [-WORLD, 0, WORLD] as shift (shift)}
        <path class="land" d={path} transform="translate({shift} 0)" />
      {/each}
      <rect class="mark" stroke={COLOR_STYLE.frame} {...shown.mark} />
    </svg>
    <button type="button" class="quiet icon hide" aria-label="Übersichtskarte ausblenden" title="Übersichtskarte ausblenden" onclick={() => (open = false)}>
      <Icon name="close" />
    </button>
  </figure>
{:else}
  <button type="button" class="show" onclick={() => (open = true)}>
    <Icon name="map" /> Übersichtskarte
  </button>
{/if}

<style>
  figure,
  .show {
    border: 0;
    background: var(--paper);
    box-shadow:
      0 0 0 1px rgb(22 22 26 / 0.06),
      0 8px 24px -10px rgb(22 22 26 / 0.28);
  }
  figure {
    border-radius: var(--radius-panel);
    position: relative;
    margin: 0;
    padding: var(--s1);
    width: max-content;
  }
  svg {
    display: block;
    border-radius: calc(var(--radius-panel) - var(--s1));
    background: var(--desk);
  }
  .land,
  .mark {
    fill: none;
    vector-effect: non-scaling-stroke;
  }
  .land {
    stroke: var(--line-strong);
    stroke-width: 1;
  }
  .mark {
    stroke-width: 2;
  }
  .hide {
    position: absolute;
    top: var(--s2);
    right: var(--s2);
    width: 1.5rem;
    min-height: 1.5rem;
    background: var(--veil);
  }
  .show {
    width: max-content;
    min-height: 2.75rem;
    padding: 0 var(--s4);
    border-radius: 99px;
  }
</style>
