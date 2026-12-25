/** The search for an article with stored answers of Wikipedia, Wikidata and Commons. */
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { parsePlan } from '../../src/core/file.ts';
import { articleUrl, createPlaceInfo, placeQueryOf, type Fetch, type Timing } from '../../src/geo/place-info.ts';

const stored: Record<string, unknown> = JSON.parse(
  readFileSync(new URL('../fixtures/wikimedia.json', import.meta.url), 'utf8'),
);

function queryOf(example: string, name: string) {
  const plan = parsePlan(readFileSync(new URL(`../../beispiele/${example}.dampfross.json`, import.meta.url), 'utf8'));
  return placeQueryOf(plan, plan.places.find((p) => p.name === name)!)!;
}
const KIEL = () => queryOf('deutschland', 'Kiel');

const answer = (body: unknown, status = 200, headers: Record<string, string> = {}) => ({
  ok: status === 200,
  status,
  headers: { get: (name: string) => headers[name] ?? null },
  json: async () => body,
});

/** Answers from the store; `change` alters or replaces one answer. */
function service(change: (url: string, body: any) => unknown = (_, body) => body) {
  const asked: string[] = [];
  const fetch: Fetch = async (url) => {
    asked.push(url);
    if (!(url in stored)) throw new Error(`No stored answer for ${url}`);
    return answer(change(url, structuredClone(stored[url])));
  };
  return { asked, fetch };
}

/** A clock that jumps over pauses and notes them. */
function clock() {
  let time = Date.parse('2026-12-25T12:00:00Z');
  const waited: number[] = [];
  const timing: Timing = {
    now: () => time,
    async wait(milliseconds) {
      waited.push(milliseconds);
      time += milliseconds;
    },
  };
  return { timing, waited };
}

test('only plans from real landscape and places with a name are looked up', () => {
  const plan = parsePlan(readFileSync(new URL('../../beispiele/deutschland.dampfross.json', import.meta.url), 'utf8'));
  const place = plan.places.find((p) => p.name === 'Kiel')!;
  const { geo, ...drawn } = plan;
  expect(placeQueryOf(drawn, place)).toBeNull();
  expect(placeQueryOf(plan, { ...place, name: ' ' })).toBeNull();
  const query = placeQueryOf(plan, place)!;
  expect(query.special).toBe(false);
  expect(Math.abs(query.lat - 54.32)).toBeLessThan(0.3);
  expect(Math.abs(query.lon - 10.14)).toBeLessThan(0.4);
});

test('the article of that name nearby, two sentences and a photo with its credits, in three requests', async () => {
  const { asked, fetch } = service();
  const info = (await createPlaceInfo(fetch).lookup(KIEL()))!;
  expect(info.title).toBe('Kiel');
  expect(info.url).toBe('https://de.wikipedia.org/wiki/Kiel');
  expect(info.text).toBe(
    'Kiel ist die Landeshauptstadt Schleswig-Holsteins. Mit 251.842 Einwohnern (31. Dezember 2025) ist sie dessen bevölkerungsreichste Stadt.',
  );
  expect(info.photo!.url).toMatch(/^https:\/\/[\w.]+\.wikimedia\.org\//);
  expect(info.photo!.page).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
  expect(info.photo!.author).not.toBe('');
  expect(info.photo!.author).not.toContain('<');
  expect(info.photo!.license).toContain('CC BY');
  expect(info.photo!.licenseUrl).toMatch(/^https:\/\/creativecommons\.org\//);
  expect(asked.map((url) => new URL(url).host)).toEqual(['de.wikipedia.org', 'www.wikidata.org', 'commons.wikimedia.org']);
});

test('a special destination takes the article of its name far outside the field', async () => {
  const query = queryOf('deutschland', 'Wien');
  const info = await createPlaceInfo(service().fetch).lookup(query);
  expect(query.special).toBe(true);
  expect(info!.title).toBe('Wien');
});

test('a name that means several things is searched nearby, among towns only', async () => {
  const { asked, fetch } = service();
  const info = await createPlaceInfo(fetch).lookup(queryOf('nordseekueste', 'Heide'));
  expect(info!.title).toBe('Heide (Holstein)');
  expect(info!.url).toBe('https://de.wikipedia.org/wiki/Heide_(Holstein)');
  expect(asked.some((url) => url.includes('nearcoord'))).toBe(true);
});

test('nothing found stays nothing without asking again', async () => {
  const { asked, fetch } = service();
  const source = createPlaceInfo(fetch);
  const query = queryOf('schweiz', 'Schwyz');
  expect(await source.lookup(query)).toBeNull();
  const count = asked.length;
  expect(await source.lookup(query)).toBeNull();
  expect(asked).toHaveLength(count);
});

describe('photo', () => {
  const without = (key: string) => (url: string, body: any) => {
    if (url.startsWith('https://commons.')) delete body.query.pages[0].imageinfo[0].extmetadata[key];
    return body;
  };
  test.each(['Artist', 'LicenseShortName', 'LicenseUrl'])('none without %s', async (key) => {
    const info = await createPlaceInfo(service(without(key)).fetch).lookup(KIEL());
    expect(info!.photo).toBeNull();
    expect(info!.text).not.toBe('');
  });

  test('public domain needs no license link, an unsafe one is never linked', async () => {
    const change = (license: string, link: string) => (url: string, body: any) => {
      if (url.startsWith('https://commons.')) {
        const data = body.query.pages[0].imageinfo[0].extmetadata;
        data.LicenseShortName.value = license;
        data.LicenseUrl.value = link;
      }
      return body;
    };
    const free = await createPlaceInfo(service(change('Public domain', 'javascript:alert(1)')).fetch).lookup(KIEL());
    expect(free!.photo).toMatchObject({ license: 'Public domain', licenseUrl: null });
    const bound = await createPlaceInfo(service(change('CC BY 4.0', 'javascript:alert(1)')).fetch).lookup(KIEL());
    expect(bound!.photo).toBeNull();
  });

  test('a silent image service costs only the photo, which is tried again', async () => {
    let down = true;
    const { fetch } = service();
    const source = createPlaceInfo(async (url, init) => {
      if (down && url.startsWith('https://commons.')) return answer({}, 503);
      return fetch(url, init);
    });
    expect((await source.lookup(KIEL()))!.photo).toBeNull();
    down = false;
    expect((await source.lookup(KIEL()))!.photo).not.toBeNull();
  });
});

test('one request at a time, and a lookup nobody waits for any more is not started', async () => {
  const { asked, fetch } = service();
  let running = 0;
  let most = 0;
  const source = createPlaceInfo(async (url, init) => {
    most = Math.max(most, ++running);
    await new Promise((resolve) => setTimeout(resolve, 1));
    running--;
    return fetch(url, init);
  });
  const gone = new AbortController();
  const first = source.lookup(KIEL());
  const second = source.lookup(queryOf('nordseekueste', 'Heide'), gone.signal);
  const third = source.lookup(queryOf('deutschland', 'Wien'));
  gone.abort();
  await expect(second).rejects.toThrow();
  await Promise.all([first, third]);
  expect(most).toBe(1);
  expect(asked.some((url) => url.includes('Heide'))).toBe(false);
});

test('“too many requests” is followed by the pause the service asks for', async () => {
  const { timing, waited } = clock();
  const { fetch } = service();
  let refused = false;
  const source = createPlaceInfo(async (url, init) => {
    if (!refused) {
      refused = true;
      return answer({}, 429, { 'retry-after': '7' });
    }
    return fetch(url, init);
  }, timing);
  expect((await source.lookup(KIEL()))!.title).toBe('Kiel');
  expect(waited).toEqual([7000]);
});

test('a service that keeps refusing fails the lookup, which can be tried again later', async () => {
  const { timing, waited } = clock();
  let asked = 0;
  const source = createPlaceInfo(async () => {
    asked++;
    return answer({}, 429);
  }, timing);
  await expect(source.lookup(KIEL())).rejects.toThrow('429');
  expect(asked).toBe(3);
  expect(waited).toEqual([30_000, 30_000]);
  // The pause also holds for the next place.
  await expect(source.lookup(queryOf('deutschland', 'Wien'))).rejects.toThrow('429');
  expect(waited[2]).toBe(30_000);
});

test('an error in the body is a failure, not “nothing”', async () => {
  let asked = 0;
  const source = createPlaceInfo(async () => {
    asked++;
    return answer({ error: { code: 'ratelimited' } });
  });
  await expect(source.lookup(KIEL())).rejects.toThrow('ratelimited');
  await expect(source.lookup(KIEL())).rejects.toThrow('ratelimited');
  expect(asked).toBe(2);
});

test('article addresses', () => {
  expect(articleUrl('Freiburg im Breisgau')).toBe('https://de.wikipedia.org/wiki/Freiburg_im_Breisgau');
  expect(articleUrl('A/B?#')).toBe('https://de.wikipedia.org/wiki/A/B%3F%23');
});
