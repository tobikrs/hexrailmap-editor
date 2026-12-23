/** Verbindet die Vorschau mit den Nachrichten eines Workers. Den Worker selbst startet `ui/live-worker.ts`. */
import { serveFiles, type FilePort } from './files.ts';
import { Preview, type CountryChoice, type LiveMessage, type PlanArea, type PreviewInput, type View } from './preview.ts';

export type LiveRequest =
  | { type: 'show'; view: View }
  /** Diese Blöcke (`blockKey`) wurden verworfen, ohne Angabe alle der Stufe. */
  | { type: 'forget'; lattice: string; blocks?: readonly string[] }
  /** Welche Länder stehen für diesen Plan als Heimat zur Wahl? */
  | { type: 'countries'; id: number; area: PlanArea }
  /** Mit dem Anschluss, über den der Plan-Worker seine Dateien holt. */
  | { type: 'files' };

/** Antwort auf `countries` mit derselben Nummer; `null`, wenn sich die Länderflächen nicht laden ließen. */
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
