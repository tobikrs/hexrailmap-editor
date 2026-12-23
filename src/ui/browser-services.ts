import atlasUrl from 'world-atlas/countries-10m.json?url';
import type { WorldAtlas } from '../geo/borders.ts';
import { GeoLoadError, type Services } from '../geo/load.ts';

/** Zuletzt geladene Dateien, damit ein leicht verschobener Ausschnitt schnell bereitsteht. */
const CACHE_SIZE = 250;
const cache = new Map<string, Uint8Array | null>();
/** Länger wartet niemand gern auf eine einzelne Kachel. */
const TIMEOUT = 20_000;

export const browserServices: Services = {
  async get(url, signal) {
    const known = cache.get(url);
    if (known !== undefined) return known;
    const timeout = AbortSignal.timeout(TIMEOUT);
    const response = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    if (response.status !== 404 && !response.ok) throw new Error(`HTTP ${response.status}`);
    const bytes = response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
    if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value!);
    cache.set(url, bytes);
    return bytes;
  },

  async decodePng(bytes) {
    // Ohne Farbanpassung, denn die Farben sind hier Zahlen.
    const bitmap = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>]), {
      colorSpaceConversion: 'none',
      premultiplyAlpha: 'none',
    });
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    return context.getImageData(0, 0, canvas.width, canvas.height).data;
  },
};

let atlas: Promise<WorldAtlas> | null = null;

/** Ländergrenzen, erst geladen, wenn sie gebraucht werden (rund 3,6 MB, liegen der App bei). */
export function loadAtlas(): Promise<WorldAtlas> {
  atlas ??= fetch(atlasUrl)
    .then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json() as Promise<WorldAtlas>;
    })
    .catch((error: unknown) => {
      atlas = null;
      throw new GeoLoadError('Die Ländergrenzen ließen sich nicht laden.', { cause: error });
    });
  return atlas;
}
