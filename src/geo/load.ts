/** Loads all map data for an excerpt. Network and image decoding come from outside. */
import { boardSize, type Point } from '../core/hex.ts';
import { elevationGrid, ELEVATION_TILE } from './elevation.ts';
import { domesticSettlements } from './generate/countries.ts';
import { importance } from './generate/places.ts';
import type { Country, GeoData } from './generate/types.ts';
import { largeRiversIn } from './large-rivers.ts';
import {
  frameRect,
  parallelLength,
  projectionOf,
  tilesIn,
  toWorld,
  type Frame,
  type Rect,
} from './mercator.ts';
import { decodeSettlements, decodeTiles, mergeSettlements, type TileBytes, type TileId } from './tiles.ts';

export const TILEJSON_URL = 'https://tiles.openfreemap.org/planet';
export const ELEVATION_URL =
  'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

const MAX_TILE_ZOOM = 14;
/** A tile of the main zoom level shows roughly this many fields across. */
const FIELDS_PER_TILE = 8;
/** Elevation points per field width. */
const ELEVATION_SAMPLES = 12;
const PARALLEL_REQUESTS = 6;
/** Fewer possible places in the excerpt: load a finer zoom level too. */
const MIN_CANDIDATES = 60;
/** Margin in mm, so that coasts and rivers at the plan edge are complete. */
const MARGIN = 14;

export interface Services {
  /** Content of an address; `null` if it does not exist (404). Throws on network errors. */
  get(url: string, signal?: AbortSignal): Promise<Uint8Array | null>;
  /** RGBA pixels of a PNG. */
  decodePng(bytes: Uint8Array): Promise<Uint8Array | Uint8ClampedArray>;
}

export interface LoadOptions {
  signal?: AbortSignal;
  countries?: readonly Country[];
  /** Home countries (`Country.id`), if abroad is to be delimited. */
  home?: readonly string[] | null;
  /** `false`: without heights, when the hills are already fixed. */
  heights?: boolean;
  /** The search for places loads at most this many finer levels; each has around four times as many tiles. */
  finerLevels?: number;
}

/** Error with a message for the user. */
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
  const { signal, heights: wantsHeights = true } = options;
  const projection = projectionOf(frame);
  const near = frameRect(frame, MARGIN);
  const zoom = tileZoom(frame);
  const template = await tileTemplate(services, signal);

  const mainTiles = tilesIn(near, zoom);
  // Coarser levels show which places are important, the coarsest also the surroundings for special
  // destinations.
  const middleTiles = tilesIn(near, zoom - 1);
  const wideZoom = Math.max(3, zoom - 3);
  const size = boardSize(frame.cols, frame.rows);
  const wideTiles = tilesIn(frameRect(frame, 0.6 * Math.max(size.width, size.height)), wideZoom);
  const heightTiles = wantsHeights ? tilesIn(near, elevationZoom(frame)) : [];

  const limit = limiter(PARALLEL_REQUESTS);

  const vector = (tile: TileId): Promise<TileBytes> =>
    limit(async () => {
      const bytes = await request(services, tileUrl(template, tile), signal);
      return { ...tile, bytes: bytes ?? new Uint8Array() };
    });
  const height = (tile: TileId) =>
    limit(async () => {
      try {
        const bytes = await request(services, tileUrl(ELEVATION_URL, tile), signal);
        return bytes && { ...tile, pixels: await services.decodePng(bytes) };
      } catch (error) {
        // Without heights there is still a usable plan, just without hills.
        if (signal?.aborted) throw error;
        return null;
      }
    });

  const [largeRivers, main, middle, wide, heights] = await Promise.all([
    largeRiversIn(frame),
    Promise.all(mainTiles.map(vector)),
    Promise.all(middleTiles.map(vector)),
    Promise.all(wideTiles.map(vector)),
    Promise.all(heightTiles.map(height)),
  ]);

  const decoded = decodeTiles(main, projection);
  const data: GeoData = {
    cols: frame.cols,
    rows: frame.rows,
    metersPerField: frame.metersPerField,
    ...decoded,
    largeRivers,
    settlements: mergeSettlements(
      decoded.settlements,
      decodeSettlements(middle, projection, -1),
      decodeSettlements(wide, projection, wideZoom - zoom),
    ),
    elevation: elevationGrid(heights.filter((t) => t !== null), projection),
    countries: [...(options.countries ?? [])],
  };
  return addSettlements(frame, data, services, options);
}

/**
 * Loads places from finer zoom levels until enough are available. With home countries, only the places there
 * count.
 */
async function addSettlements(
  frame: Frame,
  data: GeoData,
  services: Services,
  { signal, home = null, finerLevels = 2 }: Pick<LoadOptions, 'signal' | 'home' | 'finerLevels'> = {},
): Promise<GeoData> {
  const projection = projectionOf(frame);
  const zoom = tileZoom(frame);
  const size = boardSize(frame.cols, frame.rows);
  let { settlements } = data;
  const enough = () =>
    domesticSettlements(
      data,
      settlements.filter((s) => inside(s.at, size) && importance(s, frame.metersPerField) > 0),
      home,
    ).length >= MIN_CANDIDATES;
  const area = homeRect(frame, data.countries, home);
  const limit = limiter(PARALLEL_REQUESTS);
  for (let z = zoom + 1; z <= Math.min(zoom + finerLevels, MAX_TILE_ZOOM); z++) {
    if (enough()) break;
    const template = await tileTemplate(services, signal);
    const finer = await Promise.all(
      tilesIn(area, z).map((tile) =>
        limit(async (): Promise<TileBytes> => {
          const bytes = await request(services, tileUrl(template, tile), signal);
          return { ...tile, bytes: bytes ?? new Uint8Array() };
        }),
      ),
    );
    settlements = mergeSettlements(settlements, decodeSettlements(finer, projection, z - zoom));
  }
  signal?.throwIfAborted();
  return { ...data, settlements };
}

/** The part of the frame in which the home countries lie; without home countries the whole. */
function homeRect(frame: Frame, countries: readonly Country[], home: readonly string[] | null): Rect {
  const rect = frameRect(frame);
  if (home === null) return rect;
  const projection = projectionOf(frame);
  const area = { left: rect.right, right: rect.left, top: rect.bottom, bottom: rect.top };
  for (const { id, polygons } of countries) {
    if (!home.includes(id)) continue;
    for (const [outline = []] of polygons) {
      for (const p of outline.map((mm) => toWorld(projection, mm))) {
        area.left = Math.min(area.left, p.x);
        area.right = Math.max(area.right, p.x);
        area.top = Math.min(area.top, p.y);
        area.bottom = Math.max(area.bottom, p.y);
      }
    }
  }
  return {
    left: Math.max(area.left, rect.left),
    right: Math.min(area.right, rect.right),
    top: Math.max(area.top, rect.top),
    bottom: Math.min(area.bottom, rect.bottom),
  };
}

const inside = (p: Point, size: { width: number; height: number }): boolean =>
  p.x >= 0 && p.y >= 0 && p.x <= size.width && p.y <= size.height;

/** The tile address contains a date and changes; that is why it is only in the TileJSON. */
export async function tileTemplate(services: Services, signal?: AbortSignal): Promise<string> {
  const bytes = await request(services, TILEJSON_URL, signal);
  try {
    const template: unknown = JSON.parse(new TextDecoder().decode(bytes ?? new Uint8Array())).tiles[0];
    if (typeof template === 'string') return template;
  } catch {
    // Reported below.
  }
  throw new GeoLoadError('Der Kartendienst OpenFreeMap antwortet nicht wie erwartet. Bitte später erneut versuchen.');
}

/** A second attempt helps with short outages. */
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
