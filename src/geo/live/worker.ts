/**
 * Connects the preview with the messages of a worker. The worker itself is started by `ui/live-worker.ts`.
 */
import { serveFiles, type FilePort } from './files.ts';
import { Preview, type CountryChoice, type LiveMessage, type PlanArea, type PreviewInput, type View } from './preview.ts';

export type LiveRequest =
  | { type: 'show'; view: View }
  /** These blocks (`blockKey`) were discarded, without an argument all of the level. */
  | { type: 'forget'; lattice: string; blocks?: readonly string[] }
  /** Which countries are available as home for this plan? */
  | { type: 'countries'; id: number; area: PlanArea }
  /** With the connection over which the plan worker fetches its files. */
  | { type: 'files' };

/** Answer to `countries` with the same number; `null` if the country areas could not be loaded. */
export interface CountriesMessage {
  type: 'countries';
  id: number;
  countries: CountryChoice[] | null;
}

export interface LivePort {
  postMessage(message: LiveMessage | CountriesMessage): void;
  onmessage: ((event: MessageEvent<LiveRequest>) => void) | null;
}

export function serveLive(port: LivePort, input: Omit<PreviewInput, 'send'>): void {
  const preview = new Preview({ ...input, send: (message) => port.postMessage(message) });
  port.onmessage = (event) => {
    const { data } = event;
    if (data.type === 'show') preview.show(data.view);
    else if (data.type === 'files') serveFiles(event.ports[0] as unknown as FilePort, preview.tiles.get);
    else if (data.type === 'countries') {
      const answer = (countries: CountryChoice[] | null) => port.postMessage({ type: 'countries', id: data.id, countries });
      preview.countriesIn(data.area).then(answer, () => answer(null));
    } else preview.forget(data.lattice, data.blocks);
  };
}
