<!--
  The card of the place info at the pointer. The map reports where the pointer is (`move`) and when the card has
  to go (`close`); only movement opens it, so that nothing pops up after a click, a drag or a zoom.
-->
<script lang="ts">
  import { onDestroy } from 'svelte';
  import { parseField, type FieldKey, type Point } from '../core/hex.ts';
  import type { Place, Plan } from '../core/plan.ts';
  import type { PlaceInfo } from '../geo/place-info.ts';
  import PlaceArticle from './PlaceArticle.svelte';
  import { placeInfo } from './place-info.svelte.ts';

  interface Props {
    plan: Plan;
    /** Only the tools that do not draw show the card. */
    allowed: boolean;
    /** Middle of a field and half its width in pixels of the map. */
    locate: (col: number, row: number) => Point & { reach: number };
    width: number;
    height: number;
  }
  let { plan, allowed, locate, width, height }: Props = $props();

  /** Rest before the card opens, and time to reach it from the place. */
  const REST = 400;
  const GRACE = 300;
  /** The hand is never quite still. */
  const JITTER = 3;
  const GAP = 6;
  const EDGE = 8;

  let shown = $state.raw<{ id: string; field: FieldKey; name: string; info: PlaceInfo } | null>(null);
  let boxWidth = $state(0);
  let boxHeight = $state(0);

  /** The place whose card is wanted: loading or shown. */
  let current: string | null = null;
  let aimed: string | null = null;
  /** Closed with Esc; stays away until the pointer has left. */
  let dismissed: string | null = null;
  let from: Point | null = null;
  let opening: ReturnType<typeof setTimeout> | undefined;
  let closing: ReturnType<typeof setTimeout> | undefined;
  let request: AbortController | null = null;

  export function close(): void {
    clearTimeout(opening);
    clearTimeout(closing);
    closing = undefined;
    request?.abort();
    current = null;
    aimed = null;
    from = null;
    shown = null;
  }
  onDestroy(close);

  async function open(place: Place): Promise<void> {
    clearTimeout(closing);
    closing = undefined;
    request?.abort();
    request = new AbortController();
    const { signal } = request;
    current = place.id;
    shown = null;
    const info = await placeInfo.load(plan, place, signal);
    if (!signal.aborted && info) shown = { id: place.id, field: place.field, name: place.name, info };
  }

  function leaveSoon(): void {
    if (current !== null) closing ??= setTimeout(close, GRACE);
  }

  function stay(): void {
    clearTimeout(opening);
    clearTimeout(closing);
    closing = undefined;
  }

  /** The pointer is over this place, or over none; `at` in screen pixels. */
  export function move(place: Place | null, at: Point | null = null): void {
    const id = place?.id ?? null;
    if (id !== dismissed) dismissed = null;
    const still = id === aimed && from && at && Math.hypot(at.x - from.x, at.y - from.y) <= JITTER;
    aimed = id;
    if (id !== null && id === current) {
      stay();
      return;
    }
    leaveSoon();
    if (still) return;
    clearTimeout(opening);
    from = at;
    if (place && allowed && placeInfo.enabled && id !== dismissed) opening = setTimeout(() => void open(place), REST);
  }

  /** Gone with the place, its name, the tool or the switch. */
  const visible = $derived.by(() => {
    if (!shown || !allowed || !placeInfo.enabled) return null;
    const place = plan.places.find((p) => p.id === shown!.id);
    return place && place.field === shown.field && place.name === shown.name ? shown : null;
  });

  const position = $derived.by(() => {
    if (!visible) return null;
    const { col, row } = parseField(visible.field);
    const at = locate(col, row);
    const right = at.x + at.reach + GAP;
    const left = right + boxWidth + EDGE <= width ? right : at.x - at.reach - GAP - boxWidth;
    const within = (value: number, size: number, space: number) =>
      Math.max(EDGE, Math.min(value, space - size - EDGE));
    return { x: within(left, boxWidth, width), y: within(at.y - 3 * at.reach, boxHeight, height) };
  });

  function onkeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !visible || document.querySelector('dialog[open]')) return;
    // Esc closes only the card, not the selection too.
    event.preventDefault();
    event.stopPropagation();
    dismissed = visible.id;
    close();
  }
</script>

<svelte:window onkeydowncapture={onkeydown} onblur={() => clearTimeout(opening)} />

{#if visible && position}
  <div
    class="card"
    role="group"
    aria-label="Ortsinfo"
    style:left="{position.x}px"
    style:top="{position.y}px"
    style:max-height="{height - 2 * EDGE}px"
    bind:offsetWidth={boxWidth}
    bind:offsetHeight={boxHeight}
    onpointerenter={stay}
    onpointerleave={leaveSoon}
  >
    <PlaceArticle info={visible.info} />
  </div>
{/if}

<style>
  .card {
    position: absolute;
    /* Above the bars that float over the map. */
    z-index: 4;
    width: min(18.75rem, calc(100% - 1rem));
    overflow: hidden auto;
    border-radius: var(--radius-panel);
    background: var(--paper);
    box-shadow: var(--sheet-shadow);
  }
</style>
