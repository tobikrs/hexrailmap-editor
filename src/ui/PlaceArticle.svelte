<!-- Photo, name, two sentences, link and credits of one place. Text from the services stays text. -->
<script lang="ts">
  import type { PlaceInfo } from '../geo/place-info.ts';
  import { WIKIPEDIA_TEXT_LICENSE } from '../geo/services.ts';

  /** `compact`: in the properties, where the photo takes less room. */
  let { info, compact = false }: { info: PlaceInfo; compact?: boolean } = $props();

  /** Address of a photo that did not load; it and its credit are left out. */
  let broken = $state('');
  const photo = $derived(info.photo && info.photo.url !== broken ? info.photo : null);
</script>

{#snippet link(url: string | null, text: string)}
  {#if url}<a href={url} target="_blank" rel="noopener noreferrer">{text}</a>{:else}{text}{/if}
{/snippet}

<article class={{ compact }} data-testid="ortsinfo">
  {#if photo}
    <!-- Without cookies; the address comes with the answer of Commons. -->
    <img
      src={photo.url}
      width={photo.width}
      height={photo.height}
      alt="Foto: {info.title}"
      crossorigin="anonymous"
      onerror={() => (broken = photo.url)}
    />
  {/if}
  <div class="body">
    <h3>{info.title}</h3>
    <p>{info.text}</p>
    <p class="more">{@render link(info.url, 'Weiterlesen auf Wikipedia ↗')}</p>
    <p class="credit">
      {#if photo}
        {@render link(photo.page, 'Foto')}: {photo.author}, {@render link(photo.licenseUrl, photo.license)}<br />
      {/if}
      Text: Wikipedia, {@render link(WIKIPEDIA_TEXT_LICENSE.url, WIKIPEDIA_TEXT_LICENSE.name)}
    </p>
  </div>
</article>

<style>
  article {
    overflow-wrap: anywhere;
  }
  img {
    display: block;
    width: 100%;
    height: auto;
    max-height: 14rem;
    /* The whole picture: cutting it would change the work. */
    object-fit: contain;
    background: var(--hover);
  }
  /* Name and text first: beside an open list, only the top of this part is in view. */
  .compact {
    display: flex;
    flex-direction: column;
  }
  .compact img {
    order: 1;
    max-height: 12rem;
  }
  .body {
    display: grid;
    gap: var(--s2);
    padding: var(--s3) var(--s4);
  }
  h3 {
    font-family: var(--font-voice);
    font-size: var(--text-l);
    font-weight: 600;
    line-height: 1.2;
    color: var(--ink);
  }
  .more {
    font-weight: 600;
  }
  .credit {
    font-size: var(--text-s);
    color: var(--muted);
  }
  a {
    color: inherit;
  }
</style>
