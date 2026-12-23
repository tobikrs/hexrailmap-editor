/** Lädt alle Kartendaten für einen Ausschnitt. Netz und Bilddekodierung kommen von außen. */
import { boardSize, type Point } from '../core/hex.ts';
import { elevationGrid, ELEVATION_TILE } from './elevation.ts';
import { importance } from './generate/places.ts';
import type { Country, GeoData } from './generate/types.ts';
import { frameRect, parallelLength, projectionOf, tilesIn, type Frame } from './mercator.ts';
import { decodeSettlements, decodeTiles, mergeSettlements, type TileBytes, type TileId } from './tiles.ts';

export const TILEJSON_URL = 'https://tiles.openfreemap.org/planet';
export const ELEVATION_URL =
  'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

const MAX_TILE_ZOOM = 14;
/** So viele Felder zeigt eine Kachel der Hauptzoomstufe ungefähr in der Breite. */
const FIELDS_PER_TILE = 8;
/** Höhenpunkte je Feldbreite. */
const ELEVATION_SAMPLES = 12;
const PARALLEL_REQUESTS = 6;
/** Weniger mögliche Orte im Ausschnitt: feinere Zoomstufe nachladen. */
const MIN_CANDIDATES = 60;
/** Rand in mm, damit Küsten und Flüsse am Planrand vollständig sind. */
const MARGIN = 14;

export interface Services {
  /** Inhalt einer Adresse; `null`, wenn es sie nicht gibt (404). Wirft bei Netzfehlern. */
  get(url: string, signal?: AbortSignal): Promise<Uint8Array | null>;
  /** RGBA-Bildpunkte eines PNG. */
  decodePng(bytes: Uint8Array): Promise<Uint8Array | Uint8ClampedArray>;
}

export interface LoadOptions {
  signal?: AbortSignal;
  /** Fortschritt 0..1. */
  onProgress?: (done: number) => void;
  countries?: readonly Country[];
}

/** Fehler mit einer Meldung für den Nutzer. */
export class GeoLoadError extends Error {}

const clampZoom = (z: number, min: number, max: number) => Math.max(min, Math.min(max, z));

export const tileZoom = (frame: Frame): number =>
  clampZoom(
    Math.round(Math.log2(parallelLength(frame.lat) / (FIELDS_PER_TILE * frame.metersPerField))),
    4,
    MAX_TILE_ZOOM,
  );

export const elevationZoom = (frame: Frame): number =>
  clampZoom(
    Math.round(
      Math.log2(
        (parallelLength(frame.lat) * ELEVATION_SAMPLES) / (ELEVATION_TILE * frame.metersPerField),
      ),
    ),
    1,
    13,
  );

const wrap = ({ z, x, y }: TileId): TileId => ({ z, x: ((x % 2 ** z) + 2 ** z) % 2 ** z, y });
export const tileUrl = (template: string, tile: TileId): string => {
  const { z, x, y } = wrap(tile);
  return template.replace('{z}', `${z}`).replace('{x}', `${x}`).replace('{y}', `${y}`);
};

export async function loadGeoData(
  frame: Frame,
  services: Services,
  options: LoadOptions = {},
): Promise<GeoData> {
  const { signal, onProgress } = options;
  const projection = projectionOf(frame);
  const near = frameRect(frame, MARGIN);
  const zoom = tileZoom(frame);
  const template = await tileTemplate(services, signal);

  const mainTiles = tilesIn(near, zoom);
  // Gröbere Stufen zeigen, welche Orte wichtig sind, die gröbste auch die Umgebung für Sonderziele.
  const middleTiles = tilesIn(near, zoom - 1);
  const wideZoom = Math.max(3, zoom - 3);
  const size = boardSize(frame.cols, frame.rows);
  const wideTiles = tilesIn(frameRect(frame, 0.6 * Math.max(size.width, size.height)), wideZoom);
  const heightTiles = tilesIn(near, elevationZoom(frame));

  const total = mainTiles.length + middleTiles.length + wideTiles.length + heightTiles.length;
  let done = 0;
  const step = () => {
    if (!signal?.aborted) onProgress?.(Math.min(1, ++done / total));
  };
  const limit = limiter(PARALLEL_REQUESTS);

  const vector = (tile: TileId): Promise<TileBytes> =>
    limit(async () => {
      const bytes = await request(services, tileUrl(template, tile), signal);
      step();
      return { ...tile, bytes: bytes ?? new Uint8Array() };
    });
  const height = (tile: TileId) =>
    limit(async () => {
      try {
        const bytes = await request(services, tileUrl(ELEVATION_URL, tile), signal);
        return bytes && { ...tile, pixels: await services.decodePng(bytes) };
      } catch (error) {
        // Ohne Höhen gibt es immer noch einen brauchbaren Plan, nur ohne Hügel.
        if (signal?.aborted) throw error;
        return null;
      } finally {
        step();
      }
    });

  const [main, middle, wide, heights] = await Promise.all([
    Promise.all(mainTiles.map(vector)),
    Promise.all(middleTiles.map(vector)),
    Promise.all(wideTiles.map(vector)),
    Promise.all(heightTiles.map(height)),
  ]);

  const decoded = decodeTiles(main, projection);
  let settlements = mergeSettlements(
    decoded.settlements,
    decodeSettlements(middle, projection, -1),
    decodeSettlements(wide, projection, wideZoom - zoom),
  );
  const candidates = () =>
    settlements.filter((s) => inside(s.at, size) && importance(s, frame.metersPerField) > 0).length;
  for (let z = zoom + 1; z <= Math.min(zoom + 2, MAX_TILE_ZOOM); z++) {
    if (candidates() >= MIN_CANDIDATES) break;
    const finer = await Promise.all(tilesIn(frameRect(frame), z).map(vector));
    settlements = mergeSettlements(settlements, decodeSettlements(finer, projection, z - zoom));
  }
  signal?.throwIfAborted();

  return {
    cols: frame.cols,
    rows: frame.rows,
    metersPerField: frame.metersPerField,
    ...decoded,
    settlements,
    elevation: elevationGrid(heights.filter((t) => t !== null), projection),
    countries: [...(options.countries ?? [])],
  };
}

const inside = (p: Point, size: { width: number; height: number }): boolean =>
  p.x >= 0 && p.y >= 0 && p.x <= size.width && p.y <= size.height;

/** Die Kacheladresse enthält ein Datum und wechselt; deshalb steht sie nur im TileJSON. */
async function tileTemplate(services: Services, signal?: AbortSignal): Promise<string> {
  const bytes = await request(services, TILEJSON_URL, signal);
  try {
    const template: unknown = JSON.parse(new TextDecoder().decode(bytes ?? new Uint8Array())).tiles[0];
    if (typeof template === 'string') return template;
  } catch {
    // Unten gemeldet.
  }
  throw new GeoLoadError('Der Kartendienst OpenFreeMap antwortet nicht wie erwartet. Bitte später erneut versuchen.');
}

/** Ein zweiter Versuch hilft bei kurzen Aussetzern. */
async function request(
  services: Services,
  url: string,
  signal?: AbortSignal,
): Promise<Uint8Array | null> {
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    try {
      return await services.get(url, signal);
    } catch (error) {
      if (signal?.aborted) throw error;
      if (attempt === 0) continue;
      throw new GeoLoadError(
        'Die Kartendaten ließen sich nicht laden. Bitte die Internetverbindung prüfen und erneut versuchen.',
        { cause: error },
      );
    }
  }
}

function limiter(count: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (running >= count) await new Promise<void>((resolve) => waiting.push(resolve));
    else running++;
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
}
