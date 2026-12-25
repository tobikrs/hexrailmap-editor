<!-- The place info of the selected place in the properties: the way to it without a mouse. -->
<script lang="ts">
  import { untrack } from 'svelte';
  import type { Place, Plan } from '../core/plan.ts';
  import type { PlaceInfo } from '../geo/place-info.ts';
  import PlaceArticle from './PlaceArticle.svelte';
  import { placeInfo } from './place-info.svelte.ts';

  let { plan, place }: { plan: Plan; place: Place } = $props();

  let shown = $state.raw<PlaceInfo | null>(null);
  /** Only what the lookup depends on, so that changing numbers does not reload. */
  const about = $derived(JSON.stringify([place.id, place.name, place.field, place.kind === 'special']));

  $effect(() => {
    void about;
    const enabled = placeInfo.enabled;
    const request = new AbortController();
    shown = null;
    if (enabled) {
      untrack(() => placeInfo.load(plan, place, request.signal)).then((info) => {
        if (!request.signal.aborted) shown = info;
      });
    }
    return () => request.abort();
  });
</script>

{#if shown && placeInfo.enabled}
  <PlaceArticle info={shown} compact />
{/if}
