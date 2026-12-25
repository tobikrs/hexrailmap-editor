/**
 * Finds the Wikipedia article about a place of a plan, its first sentences and a free photo. The plan only knows
 * name and field, so name and rough position decide. No browser: fetching comes from outside.
 */
import { fieldCenter, parseField } from '../core/hex.ts';
import type { Place, Plan } from '../core/plan.ts';
import { projectionOf, toWorld, worldToLonLat } from './mercator.ts';
import { firstSentences, plainText, secureUrl } from './place-text.ts';
import { COMMONS_API, WIKIDATA_API, WIKIPEDIA_API, WIKIPEDIA_ARTICLE } from './services.ts';

export interface PlaceQuery {
  name: string;
  /** Special destinations stand at the rim; the real town is often far outside. */
  special: boolean;
  lat: number;
  lon: number;
  /** Real width of a field and of the plan. */
  fieldKm: number;
  planKm: number;
}

export interface Photo {
  url: string;
  width: number;
  height: number;
  /** File name on Commons and the page about it. */
  file: string;
  page: string | null;
  author: string;
  license: string;
  /** `null` only for the public domain, which has no license text. */
  licenseUrl: string | null;
}

export interface PlaceInfo {
  title: string;
  url: string;
  text: string;
  photo: Photo | null;
}

/** `null` for plans without a real excerpt and for places without a name. */
export function placeQueryOf(plan: Plan, place: Place): PlaceQuery | null {
  const name = place.name.trim();
  if (!plan.geo || !name) return null;
  const projection = projectionOf({ ...plan.geo, cols: plan.cols, rows: plan.rows });
  const { col, row } = parseField(place.field);
  const { lat, lon } = worldToLonLat(toWorld(projection, fieldCenter(col, row)));
  const fieldKm = plan.geo.metersPerField / 1000;
  return { name, special: place.kind === 'special', lat, lon, fieldKm, planKm: fieldKm * plan.cols };
}

/** Whether `title` starts with `name` as a whole word, as “Heide (Holstein)” does with “Heide”. */
const namedAfter = (title: string, name: string): boolean =>
  title.startsWith(name) && !/^\p{L}/u.test(title.slice(name.length));

/** As much of `fetch` as is used. */
export type Fetch = (
  url: string,
  init: { signal: AbortSignal },
) => Promise<{ ok: boolean; status: number; headers: { get(name: string): string | null }; json(): Promise<unknown> }>;

export interface Timing {
  now(): number;
  wait(milliseconds: number, signal?: AbortSignal): Promise<void>;
}

const TIMING: Timing = {
  now: () => Date.now(),
  wait: (milliseconds, signal) =>
    new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(signal.reason);
      const stop = () => {
        clearTimeout(timer);
        reject(signal!.reason);
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', stop);
        resolve();
      }, milliseconds);
      signal?.addEventListener('abort', stop, { once: true });
    }),
};

const TIMEOUT = 10_000;
/** Pause after “too many requests” that names no time. */
const DEFAULT_PAUSE = 30_000;
const TRIES = 3;
const PHOTO_WIDTH = '500';
/** Enough for two sentences, even if long names in brackets come first. */
const EXTRACT_LENGTH = '1200';

interface Page {
  title: string;
  index?: number;
  missing?: boolean;
  coordinates?: { lat: number; lon: number; type?: string }[];
  pageprops?: { wikibase_item?: string; disambiguation?: string };
  extract?: string;
}

const EXTRACT = { exintro: '1', explaintext: '1', exchars: EXTRACT_LENGTH };
const PLACE_PROPS = { prop: 'coordinates|pageprops', coprop: 'type', ppprop: 'wikibase_item|disambiguation' };

function kilometres(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

export const articleUrl = (title: string): string =>
  WIKIPEDIA_ARTICLE + encodeURIComponent(title.replaceAll(' ', '_')).replace(/%2F/g, '/').replace(/%2C/g, ',');

export function createPlaceInfo(fetch: Fetch, timing: Timing = TIMING) {
  /** Answers until the app is closed, including “there is nothing”. Failures are asked again. */
  const known = new Map<string, PlaceInfo | null>();
  let pausedUntil = 0;
  let queue: Promise<unknown> = Promise.resolve();

  const keyOf = (q: PlaceQuery): string =>
    JSON.stringify([q.name, q.special, q.lat.toFixed(3), q.lon.toFixed(3), q.fieldKm, q.planKm]);

  async function ask(api: string, parameters: Record<string, string>, signal?: AbortSignal): Promise<any> {
    const url = `${api}?${new URLSearchParams({ format: 'json', formatversion: '2', origin: '*', ...parameters })}`;
    for (let attempt = 1; ; attempt++) {
      const pause = pausedUntil - timing.now();
      if (pause > 0) await timing.wait(pause, signal);
      // Not stopped by `signal`: what is under way ends and is kept.
      const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) });
      if (response.status === 429) {
        const header = response.headers.get('retry-after') ?? '';
        const seconds = Number(header);
        const delay = header && Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - timing.now();
        pausedUntil = timing.now() + (delay > 0 ? delay : DEFAULT_PAUSE);
        if (attempt < TRIES) continue;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const answer = (await response.json()) as { error?: { code?: string } };
      if (answer.error) throw new Error(`API ${answer.error.code}`);
      return answer;
    }
  }

  async function article(q: PlaceQuery, signal?: AbortSignal): Promise<Page | null> {
    const near = Math.max(3, 2 * q.fieldKm);
    const distance = (page: Page) => (page.coordinates?.[0] ? kilometres(q, page.coordinates[0]) : Infinity);

    // These characters cannot be part of a title; `|` would even ask for several.
    if (!/[|#<>[\]{}]/.test(q.name)) {
      const answer = await ask(
        WIKIPEDIA_API,
        { action: 'query', titles: q.name, redirects: '1', ...PLACE_PROPS, ...EXTRACT, prop: 'coordinates|pageprops|extracts' },
        signal,
      );
      const page: Page | undefined = answer.query?.pages?.[0];
      if (
        page &&
        !page.missing &&
        page.pageprops?.disambiguation === undefined &&
        // Only a special destination is named after a whole country; “Luxemburg” as a town is the city.
        (q.special || page.coordinates?.[0]?.type !== 'country') &&
        // A redirect may lead to something larger that only contains the place; then it has to name it.
        (namedAfter(page.title, q.name) || firstSentences(page.extract ?? '').includes(q.name))
      ) {
        // Special destinations: the same page, but it may lie up to one plan width away.
        if (distance(page) <= (q.special ? Math.max(near, q.planKm) : near)) return page;
      }
    }

    const name = q.name.replaceAll('"', ' ');
    const answer = await ask(
      WIKIPEDIA_API,
      {
        action: 'query',
        generator: 'search',
        gsrsearch: `intitle:"${name}" nearcoord:${Math.ceil(near)}km,${q.lat.toFixed(4)},${q.lon.toFixed(4)}`,
        gsrlimit: '10',
        colimit: '10',
        ...PLACE_PROPS,
      },
      signal,
    );
    const hit = ((answer.query?.pages ?? []) as Page[])
      .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
      // Only towns and municipalities, and the name must start the title as a whole word.
      .find(
        (page) =>
          /^(city|adm)/.test(page.coordinates?.[0]?.type ?? '') &&
          namedAfter(page.title, q.name) &&
          page.pageprops?.disambiguation === undefined,
      );
    if (!hit) return null;
    const text = await ask(WIKIPEDIA_API, { action: 'query', titles: hit.title, prop: 'extracts', ...EXTRACT }, signal);
    return { ...hit, extract: text.query?.pages?.[0]?.extract };
  }

  /** The image of the Wikidata entry; the main image of an article is mostly a coat of arms or a map. */
  async function photo(item: string, signal?: AbortSignal): Promise<Photo | null> {
    const claims = await ask(WIKIDATA_API, { action: 'wbgetclaims', entity: item, property: 'P18' }, signal);
    const images: { rank?: string; mainsnak?: { datavalue?: { value?: unknown } } }[] = claims.claims?.P18 ?? [];
    const image = images.find((c) => c.rank === 'preferred') ?? images.find((c) => c.rank !== 'deprecated');
    const file = image?.mainsnak?.datavalue?.value;
    if (typeof file !== 'string') return null;
    const answer = await ask(
      COMMONS_API,
      {
        action: 'query',
        titles: `File:${file}`,
        prop: 'imageinfo',
        iiprop: 'url|extmetadata',
        iiurlwidth: PHOTO_WIDTH,
        iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl',
      },
      signal,
    );
    const info = answer.query?.pages?.[0]?.imageinfo?.[0];
    const value = (key: string): string => plainText(String(info?.extmetadata?.[key]?.value ?? ''));
    const url = secureUrl(info?.thumburl);
    const author = value('Artist');
    const license = value('LicenseShortName');
    const licenseUrl = secureUrl(info?.extmetadata?.LicenseUrl?.value, true);
    // No photo without photographer and license.
    if (!url || !author || !license || (!licenseUrl && !/public domain|^cc0|^pd\b|gemeinfrei/i.test(license))) {
      return null;
    }
    const page = secureUrl(info.descriptionurl);
    return { url, width: info.thumbwidth, height: info.thumbheight, file, page, author, license, licenseUrl };
  }

  async function find(q: PlaceQuery, signal?: AbortSignal): Promise<PlaceInfo | null> {
    const page = await article(q, signal);
    const text = page?.extract ? firstSentences(page.extract, page.title) : '';
    if (!page || !text) return null;
    const item = page.pageprops?.wikibase_item;
    // A missing photo must not cost the text; then the place is asked again next time.
    let picture: Photo | null = null;
    let complete = true;
    if (item) {
      try {
        picture = await photo(item, signal);
      } catch {
        complete = false;
      }
    }
    const info = { title: page.title, url: articleUrl(page.title), text, photo: picture };
    if (complete) known.set(keyOf(q), info);
    return info;
  }

  return {
    /**
     * One place at a time. `signal` drops a lookup that has not started yet or waits for a pause to end.
     * Throws if a service does not answer.
     */
    lookup(q: PlaceQuery, signal?: AbortSignal): Promise<PlaceInfo | null> {
      const key = keyOf(q);
      if (known.has(key)) return Promise.resolve(known.get(key)!);
      const result = queue.then(async () => {
        signal?.throwIfAborted();
        if (known.has(key)) return known.get(key)!;
        const info = await find(q, signal);
        if (!info) known.set(key, null);
        return info;
      });
      queue = result.catch(() => {});
      return result;
    },
  };
}
