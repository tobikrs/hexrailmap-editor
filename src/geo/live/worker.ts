/** Verbindet die Vorschau mit den Nachrichten eines Workers. Den Worker selbst startet `ui/live-worker.ts`. */
import { serveFiles, type FilePort } from './files.ts';
import { Preview, type LiveMessage, type PreviewInput, type View } from './preview.ts';

export type LiveRequest =
  | { type: 'show'; view: View }
  /** Diese Blöcke (`blockKey`) wurden verworfen, ohne Angabe alle der Stufe. */
  | { type: 'forget'; lattice: string; blocks?: readonly string[] }
  /** Mit dem Anschluss, über den der Plan-Worker seine Dateien holt. */
  | { type: 'files' };

export interface LivePort {
  postMessage(message: LiveMessage): void;
  onmessage: ((event: MessageEvent<LiveRequest>) => void) | null;
}

export function serveLive(port: LivePort, input: Omit<PreviewInput, 'send'>): void {
  const preview = new Preview({ ...input, send: (message) => port.postMessage(message) });
  port.onmessage = (event) => {
    const { data } = event;
    if (data.type === 'show') preview.show(data.view);
    else if (data.type === 'files') serveFiles(event.ports[0] as unknown as FilePort, preview.tiles.get);
    else preview.forget(data.lattice, data.blocks);
  };
}
