/** Place search with Photon (data from OpenStreetMap). Only on submit, not on every keystroke. */
import { EARTH_CIRCUMFERENCE, parallelLength } from './mercator.ts';
import { GeoLoadError, type Services } from './load.ts';

export const SEARCH_URL = 'https://photon.komoot.io/api/';

export interface SearchHit {
  name: string;
  /** Region and country to tell equal names apart. */
  detail: string;
  lat: number;
  lon: number;
  /** Extent in metres, `null` for points. */
  size: { width: number; height: number } | null;
}

export async function searchPlaces(
  query: string,
  services: Pick<Services, 'get'>,
  signal?: AbortSignal,
): Promise<SearchHit[]> {
  const url = `${SEARCH_URL}?${new URLSearchParams({ q: query, limit: '6', lang: 'de' })}`;
  try {
    const bytes = await services.get(url, signal);
    return parseHits(JSON.parse(new TextDecoder().decode(bytes ?? new Uint8Array())));
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new GeoLoadError(
      'Die Ortssuche antwortet nicht. Du kannst den Ausschnitt auch direkt auf der Karte wählen.',
      { cause: error },
    );
  }
}

interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: Record<string, unknown> & { extent?: [number, number, number, number] };
}

function parseHits(data: { features: PhotonFeature[] }): SearchHit[] {
  const hits: SearchHit[] = [];
  for (const { geometry, properties } of data.features) {
    const { name, extent } = properties;
    if (typeof name !== 'string') continue;
    const [lon, lat] = geometry.coordinates;
    const detail = ['city', 'state', 'country']
      .map((key) => properties[key])
      .filter((part): part is string => typeof part === 'string' && part !== name)
      .join(', ');
    // The same spot often appears several times in the data, for instance as an island and as a municipality.
    if (hits.some((h) => h.name === name && h.detail === detail && Math.hypot(h.lat - lat, h.lon - lon) < 0.2)) {
      continue;
    }
    hits.push({ name, detail, lat, lon, size: extent ? sizeOf(extent) : null });
  }
  return hits;
}

/** Photon names west, north, east, south. */
function sizeOf([west, north, east, south]: [number, number, number, number]) {
  return {
    width: (Math.abs(east - west) / 360) * parallelLength((north + south) / 2),
    height: (Math.abs(north - south) / 360) * EARTH_CIRCUMFERENCE,
  };
}
