/**
 * Every address of a foreign service, and what the app says when one does not answer. Nothing else in the app
 * names a foreign host. The “Über” (about) page tells which of them receives what.
 */
const OPENFREEMAP = 'https://tiles.openfreemap.org';

/** The TileJSON names the address of the vector tiles. */
export const TILEJSON_URL = `${OPENFREEMAP}/planet`;
/** Glyphs of the background map. */
export const GLYPHS_URL = `${OPENFREEMAP}/fonts/{fontstack}/{range}.pbf`;
export const ELEVATION_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
export const SEARCH_URL = 'https://photon.komoot.io/api/';

export const MAP_DOWN = 'Der Kartendienst OpenFreeMap antwortet nicht.';
export const MAP_UNEXPECTED = 'Der Kartendienst OpenFreeMap antwortet nicht wie erwartet.';
export const ELEVATION_DOWN = 'Der Höhendienst antwortet nicht.';
export const BOTH_DOWN = 'Die Kartendienste antworten nicht.';
export const SEARCH_DOWN = 'Die Ortssuche antwortet nicht.';

/** Which of the two map services an address belongs to. */
export const downMessage = (url: string): string =>
  url.startsWith(new URL(ELEVATION_URL).origin) ? ELEVATION_DOWN : MAP_DOWN;

/** The source code and the reports of this app; the only place that names the repository. */
export const REPOSITORY_URL = 'https://github.com/tobikrs/hexrailmap-editor';

/** Pages of the providers, linked from the “Über” page; the app never loads them itself. */
export const LINKS = {
  osmCopyright: 'https://www.openstreetmap.org/copyright',
  openFreeMap: 'https://openfreemap.org/',
  openFreeMapPrivacy: 'https://openfreemap.org/privacy/',
  openMapTiles: 'https://openmaptiles.org/',
  terrainTiles: 'https://github.com/tilezen/joerd/blob/master/docs/attribution.md',
  naturalEarth: 'https://www.naturalearthdata.com/',
  photon: 'https://photon.komoot.io/',
  githubPages: 'https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages',
} as const;
