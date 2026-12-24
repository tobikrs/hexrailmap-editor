/**
 * The worker for the finished plan fetches its files from the preview worker. This way both share the tile
 * store and the six connections, and the preview comes first.
 */
import type { Services } from '../load.ts';

/** One end of a `MessageChannel`. */
export interface FilePort {
  postMessage(message: unknown): void;
  onmessage: ((event: MessageEvent) => void) | null;
}

type Ask = { id: number; url: string } | { id: number; abort: true };
type Answer = { id: number; bytes: Uint8Array | null } | { id: number; error: string };

/** Answers requests with `get`. */
export function serveFiles(port: FilePort, get: Services['get']): void {
  const running = new Map<number, AbortController>();
  port.onmessage = ({ data }) => {
    const ask = data as Ask;
    if ('abort' in ask) {
      running.get(ask.id)?.abort(new Error('verworfen'));
      return;
    }
    const controller = new AbortController();
    running.set(ask.id, controller);
    get(ask.url, controller.signal)
      .then(
        (bytes) => port.postMessage({ id: ask.id, bytes }),
        (error: unknown) => {
          if (!controller.signal.aborted) port.postMessage({ id: ask.id, error: String(error) });
        },
      )
      .finally(() => running.delete(ask.id));
  };
}

/** `Services.get` over this route. */
export function remoteFiles(port: FilePort): Services['get'] {
  let count = 0;
  const open = new Map<number, { resolve: (bytes: Uint8Array | null) => void; reject: (reason: unknown) => void }>();
  port.onmessage = ({ data }) => {
    const answer = data as Answer;
    const waiting = open.get(answer.id);
    if (!waiting) return;
    open.delete(answer.id);
    if ('error' in answer) waiting.reject(new Error(answer.error));
    else waiting.resolve(answer.bytes);
  };
  return (url, signal) =>
    new Promise((resolve, reject) => {
      signal?.throwIfAborted();
      const id = ++count;
      open.set(id, { resolve, reject });
      signal?.addEventListener(
        'abort',
        () => {
          if (!open.delete(id)) return;
          port.postMessage({ id, abort: true });
          reject(signal.reason);
        },
        { once: true },
      );
      port.postMessage({ id, url });
    });
}
