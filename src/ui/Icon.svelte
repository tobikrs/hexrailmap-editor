<script lang="ts" module>
  /** Strichsymbole auf 20 × 20. */
  const PATHS = {
    select: 'M5 3l10 6.5-4.6 1L8 15.5z',
    hand: 'M10 2.5v15M2.5 10h15M7.8 4.7L10 2.5l2.2 2.2M7.8 15.3l2.2 2.2 2.2-2.2M4.7 7.8L2.5 10l2.2 2.2M15.3 7.8l2.2 2.2-2.2 2.2',
    brush: 'M16.5 3.5l-7 7M9.5 10.5l1.5 1.5M8.5 10.7c1.7.3 2.4 2 1.4 3.4-1.3 1.9-4 2.6-6.6 2.1 1.4-.7 1.6-1.7 1.8-2.9.3-1.6 1.700-2.900 3.400-2.600z',
    fill: 'M9 3.500l6.500 6.500-5.500 5.500L3.500 9zM5 8.500h9M7 1.500l2.500 2.500M17 13c.8 1.300 1.200 2 1.200 2.700a1.200 1.200 0 0 1-2.400 0c0-.7.400-1.400 1.200-2.700z',
    river: 'M4 3c4 1 5 3 3.500 5.500S6 13 10 13.500s5 1.500 6 4M12.500 3.500c-.5 2-2 3.500-4.500 4.500',
    town: 'M10 3.500a6.500 6.500 0 1 0 .01 0zM8 8.500l2-1.500v6',
    special: 'M3 5.500h14v9H3zM10 7l.9 1.900 2.100.3-1.500 1.400.4 2.100-1.900-1-1.900 1 .4-2.100L7 9.200l2.100-.3z',
    ferry: 'M3 11.500h14l-2 4H5zM6 11.500V8h7l1.500 3.500M9 8V5h2v3',
    eraser: 'M8 15.500L3.500 11l8-7.500 5 5L9 15.500zM7.500 7.300l5 5M8 15.500h9',
    undo: 'M7 4L3.500 7.500 7 11M3.500 7.500H12a4.250 4.250 0 0 1 0 8.500H8',
    redo: 'M13 4l3.500 3.500L13 11M16.500 7.500H8a4.250 4.250 0 0 0 0 8.500h4',
    fit: 'M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4',
    close: 'M5 5l10 10M15 5L5 15',
  } as const;
  export type IconName = keyof typeof PATHS;
</script>

<script lang="ts">
  let { name }: { name: IconName } = $props();
</script>

<svg viewBox="0 0 20 20" aria-hidden="true"><path d={PATHS[name]} /></svg>

<style>
  svg {
    width: 1.25rem;
    height: 1.25rem;
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
