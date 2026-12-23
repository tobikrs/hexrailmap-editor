<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';

  interface Props extends HTMLButtonAttributes {
    /** Farbe der Oberseite. */
    top?: string | undefined;
    side?: string | undefined;
    rim?: string | undefined;
    children: Snippet;
  }
  let { top, side, rim, children, class: look, ...rest }: Props = $props();
</script>

<!-- Sechseckiger Spielstein mit Dicke. Getroffen wird nur das Sechseck, nicht das Rechteck darum. -->
<button type="button" class={['hex', look]} style:--top={top} style:--edge={side} style:--rim={rim} {...rest}>
  <svg viewBox="0 0 64 80" aria-hidden="true">
    <path class="base" d="M32 12l25.500 14.700v29.600L32 71 6.500 56.300V26.700z" />
    <path class="face" d="M32 6l25.500 14.700v29.600L32 65 6.500 50.300V20.700z" />
  </svg>
  <span class="on">{@render children()}</span>
</button>

<style>
  .hex {
    position: relative;
    flex: none;
    width: var(--hex, 4rem);
    height: calc(var(--hex, 4rem) * 1.25);
    min-height: 0;
    padding: 0;
    border: 0;
    background: none;
    pointer-events: none;
  }
  .hex:hover:not(:disabled),
  .hex:active:not(:disabled) {
    background: none;
  }
  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
  }
  path {
    stroke-width: 7;
    stroke-linejoin: round;
    pointer-events: all;
    cursor: pointer;
  }
  .hex:disabled path {
    cursor: default;
  }
  .base {
    fill: var(--edge, var(--side));
    stroke: var(--edge, var(--side));
  }
  .face {
    fill: var(--top, #fff);
    stroke: var(--rim, var(--top, #fff));
  }
  .face,
  .on {
    transition: transform 0.16s cubic-bezier(0.3, 1.8, 0.5, 1);
  }
  .on {
    position: relative;
    display: grid;
    justify-items: center;
    gap: 1px;
    margin-top: -12.5%;
    font-size: 0.6875rem;
    font-stretch: 75%;
    line-height: 1.05;
    pointer-events: none;
  }
  .hex:hover:not(:disabled) :is(.face, .on) {
    transform: translateY(-3px);
  }
  .hex:is(:active, [aria-pressed='true'], [aria-pressed='true']:hover):not(:disabled) :is(.face, .on) {
    transform: translateY(4px);
  }
  .hex:focus-visible {
    outline: none;
  }
  .hex:focus-visible .face {
    stroke: var(--ink);
    stroke-width: 4;
  }
  .hex:disabled .face {
    opacity: 0.75;
  }
</style>
