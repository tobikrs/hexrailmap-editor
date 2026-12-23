import type { Component } from 'svelte';
import type { LayoutProps } from '../shell.ts';
import Abfahrt from './Abfahrt.svelte';
import Aurora from './Aurora.svelte';
import Lotse from './Lotse.svelte';
import Wabe from './Wabe.svelte';
import Zeichentisch from './Zeichentisch.svelte';

export type LayoutId = 'z' | 'a' | 'b' | 'c' | 'd';

interface Layout {
  id: LayoutId;
  name: string;
  idea: string;
  component: Component<LayoutProps>;
}

/** Oberflächen zur Wahl. Die erste ist der Standard, die übrigen öffnet `?ui=z`, `?ui=a`, `?ui=b` und `?ui=c`. */
export const LAYOUTS: readonly Layout[] = [
  { id: 'd', name: 'Lotse', idea: 'Alles schlank am Rand, oben der nächste Schritt', component: Lotse },
  { id: 'z', name: 'Zeichentisch', idea: 'Werkzeuge links, ruhig und sachlich', component: Zeichentisch },
  { id: 'a', name: 'Aurora', idea: 'Dock aus Glas über der Karte', component: Aurora },
  { id: 'b', name: 'Wabe', idea: 'Spielsteine am Rand und am Zeiger', component: Wabe },
  { id: 'c', name: 'Abfahrt', idea: 'Alle Schritte auf einer Bahnlinie', component: Abfahrt },
];

const PARAMETER = 'ui';

export function layoutFromUrl(): LayoutId {
  // Der Unit-Test übersetzt die App ohne Browser.
  const wanted = new URLSearchParams(globalThis.location?.search).get(PARAMETER)?.toLowerCase();
  return LAYOUTS.find((l) => l.id === wanted)?.id ?? LAYOUTS[0]!.id;
}

/** Merkt sich die Wahl in der Adresse, damit sie beim Neuladen bleibt. */
export function layoutToUrl(id: LayoutId): void {
  const url = new URL(location.href);
  if (id === LAYOUTS[0]!.id) url.searchParams.delete(PARAMETER);
  else url.searchParams.set(PARAMETER, id);
  history.replaceState(history.state, '', url);
}
