<script lang="ts">
  import { onMount } from 'svelte';
  import { projectionOf, toWorld, type Frame } from '../geo/mercator.ts';
  import type { MapLibre } from './basemap.ts';

  interface Props {
    frame: Frame;
    /** Ausschnitt des Editors: linke obere Ecke in mm und Bildpunkte je mm. */
    view: { x: number; y: number; scale: number };
    width: number;
    height: number;
    onproblem: (text: string) => void;
  }
  let { frame, view, width, height, onproblem }: Props = $props();

  let box: HTMLDivElement;
  let map = $state.raw<{ map: MapLibre; setView: typeof import('./basemap.ts').setMapView } | null>(null);
  const projection = $derived(projectionOf(frame));

  onMount(() => {
    let gone = false;
    let created: MapLibre | null = null;
    let reported = false;
    const report = (text: string) => {
      if (!reported) onproblem(text);
      reported = true;
    };
    void (async () => {
      try {
        const { createBasemap, setMapView } = await import('./basemap.ts');
        if (gone) return;
        created = createBasemap(box, {
          interactive: false,
          sources: 'bottom-left',
          onError: () => report('Teile der echten Karte ließen sich nicht laden.'),
        });
        map = { map: created, setView: setMapView };
      } catch (error) {
        console.warn('Karte nicht verfügbar', error);
        report('Dieser Browser kann die echte Karte nicht zeigen.');
      }
    })();
    return () => {
      gone = true;
      created?.remove();
    };
  });

  $effect(() => {
    if (!map || width === 0 || height === 0) return;
    map.map.resize();
  });
  $effect(() => {
    if (!map || width === 0) return;
    const middle = { x: view.x + width / view.scale / 2, y: view.y + height / view.scale / 2 };
    map.setView(map.map, toWorld(projection, middle), projection.worldPerMm / view.scale);
  });
</script>

<div class="basemap" bind:this={box} data-testid="echte-karte"></div>

<style>
  .basemap {
    position: absolute;
    inset: 0;
    font-size: var(--text-s);
  }
</style>
