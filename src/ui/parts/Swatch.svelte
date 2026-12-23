<script lang="ts">
  import type { Terrain } from '../../core/plan.ts';
  import { COLOR_STYLE } from '../../render/style.ts';

  let { terrain }: { terrain: Terrain } = $props();
</script>

<svg viewBox="0 0 28 31" aria-hidden="true">
  <path
    d="M14 3l11 6.250v12.500L14 28 3 21.750V9.250z"
    fill={COLOR_STYLE[terrain]}
    stroke={terrain === 'abroad' ? COLOR_STYLE.border : terrain === 'land' ? 'var(--line-strong)' : COLOR_STYLE[terrain]}
    stroke-width={terrain === 'land' ? 1.5 : 3}
    stroke-linejoin="round"
  />
</svg>

<style>
  svg {
    flex: none;
    width: var(--swatch, 1.25rem);
    height: auto;
  }
</style>
