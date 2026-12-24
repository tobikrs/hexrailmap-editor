/** Generator on the five reference regions with stored map data, without network. */
import { readFileSync } from 'node:fs';
import fontkit from '@pdf-lib/fontkit';
import { describe, expect, test } from 'vitest';
import { cacheName, offlineServices, readBundle } from '../../scripts/node-services.ts';
import { REGIONS } from '../../scripts/referenzgegenden.ts';
import { allLands } from '../../scripts/vorschau-daten.ts';
import { checkPlan } from '../../src/core/check.ts';
import { replacePlan } from '../../src/core/commands.ts';
import { brokenFerries, landAreas } from '../../src/core/ferries.ts';
import { parsePlan, serializePlan } from '../../src/core/file.ts';
import { edgeVertices, fieldAt, fieldDistance, fieldEdge, fieldKey, parseField, type FieldKey } from '../../src/core/hex.ts';
import { lonLatToWorld, projectionOf, toMm } from '../../src/geo/mercator.ts';
import { createPlan, inGame, terrainOf, type Plan } from '../../src/core/plan.ts';
import { TOWN_NUMBERS } from '../../src/core/rules.ts';
import { countriesIn } from '../../src/geo/borders.ts';
import { createBoard } from '../../src/geo/generate/board.ts';
import { borderFields, domesticSettlements } from '../../src/geo/generate/countries.ts';
import { MAX_HILL_GROUP } from '../../src/geo/generate/hills.ts';
import { generatePlan, type Generated } from '../../src/geo/generate/index.ts';
import { neighbourSpecials } from '../../src/geo/generate/places.ts';
import { DEFAULT_OPTIONS, type GenerateOptions, type GeoData } from '../../src/geo/generate/types.ts';
import { loadGeoData, tileZoom, TILEJSON_URL } from '../../src/geo/load.ts';
import { planSources } from '../../src/geo/sources.ts';
import { layoutPages, pageCount } from '../../src/render/tiling.ts';

const font = fontkit.create(
  readFileSync(
    new URL('../../node_modules/@expo-google-fonts/fira-sans/700Bold/FiraSans_700Bold.ttf', import.meta.url),
  ),
);

const loaded = new Map<string, Promise<GeoData>>();
function dataOf(id: string): Promise<GeoData> {
  let data = loaded.get(id);
  if (!data) {
    const region = REGIONS.find((r) => r.id === id)!;
    const path = new URL(`../fixtures/${id}.kacheln.gz`, import.meta.url).pathname;
    data = readBundle(path).then((files) =>
      loadGeoData(region, offlineServices(files), { countries: countriesIn(allLands(), region) }),
    );
    loaded.set(id, data);
  }
  return data;
}
const generate = async (id: string, options: Partial<GenerateOptions> = {}): Promise<Generated> =>
  generatePlan(await dataOf(id), { ...DEFAULT_OPTIONS, ...options });

const names = (plan: Plan) => plan.places.filter(inGame).map((p) => p.name);

/** Land fields beyond the border: without a land connection to a place. */
function beyond(plan: Plan): Set<FieldKey> {
  const { masses } = landAreas(plan);
  const towns = new Set(plan.places.filter(inGame).map((p) => p.field));
  const keys = masses.map((mass) => mass.map((f) => fieldKey(f % plan.cols, Math.floor(f / plan.cols))));
  return new Set(keys.filter((mass) => !mass.some((f) => towns.has(f))).flat());
}

/** Number of edges per connected river network. */
function riverSizes(plan: Plan): number[] {
  const parent = new Map<string, string>();
  const root = (v: string): string => {
    const p = parent.get(v) ?? v;
    return p === v ? v : root(p);
  };
  for (const edge of plan.rivers) {
    const [a, b] = edgeVertices(edge);
    parent.set(root(a), root(b));
  }
  const sizes = new Map<string, number>();
  for (const edge of plan.rivers) {
    const r = root(edgeVertices(edge)[0]);
    sizes.set(r, (sizes.get(r) ?? 0) + 1);
  }
  return [...sizes.values()];
}

describe.each(REGIONS)('$title', ({ id }) => {
  test('keeps the minimum values', async () => {
    const { plan, stats, notes } = await generate(id);
    expect(plan.terrain).toHaveLength(32 * 24);
    expect(notes).toEqual([]);
    expect(stats.numbers).toBe(36);
    // At most one town with three and four with two numbers, so at least 30 places.
    expect(stats.towns).toBeGreaterThanOrEqual(30);
    const sizes = plan.places.filter((p) => p.kind === 'town').map((p) => p.numbers.length);
    expect(sizes.filter((n) => n === 3).length).toBeLessThanOrEqual(1);
    expect(sizes.filter((n) => n === 2).length).toBeLessThanOrEqual(4);
    expect(stats.specials).toBe(6);
    expect(stats.unreachable).toBe(0);
    // Hills by real height: almost none in the flat land, in the mountains at most around a third.
    const flat = id === 'hamburg' || id === 'nordsee';
    expect(stats.hillShare).toBeGreaterThanOrEqual(flat ? 0 : 0.1);
    expect(stats.hillShare).toBeLessThanOrEqual(flat ? 0.05 : 0.35);
    expect(stats.largestHillGroup).toBeLessThanOrEqual(MAX_HILL_GROUP);
    expect(stats.coastMatch).toBeGreaterThanOrEqual(0.95);
    expect(stats.mouths.missed).toEqual([]);
    expect(Math.min(...riverSizes(plan))).toBeGreaterThanOrEqual(2);
  });

  test('is valid unchanged in the editor', async () => {
    const { plan } = await generate(id);
    expect(replacePlan(plan).apply(createPlan(3, 3))).toBe(plan);
    expect(brokenFerries(plan)).toEqual([]);
    expect(parsePlan(serializePlan(plan))).toEqual(plan);

    const numbers = plan.places.filter((p) => p.kind === 'town').flatMap((p) => p.numbers);
    expect(numbers.sort()).toEqual([...TOWN_NUMBERS]);
    expect(new Set(plan.places.map((p) => p.field)).size).toBe(plan.places.length);
    for (const p of plan.places) expect(['land', 'hill']).toContain(terrainOf(plan, p.field));
    // Freshly generated, the playability check reports nothing, no warnings either.
    expect(checkPlan(plan)).toEqual([]);
  });

  test('writes only names that the font contains', async () => {
    const { plan } = await generate(id);
    const chars = [...new Set(plan.places.map((p) => p.name).join('').toUpperCase())];
    expect(chars.filter((char) => !font.hasGlyphForCodePoint(char.codePointAt(0)!))).toEqual([]);
  });
});

test('the same input gives the same plan', async () => {
  const [a, b] = await Promise.all([generate('nordsee'), generate('nordsee')]);
  expect(serializePlan(a.plan)).toBe(serializePlan(b.plan));
});

test('water fields are right where there is open water', async () => {
  for (const id of ['hamburg', 'nordsee', 'israel']) {
    expect((await generate(id)).stats.waterMatch).toBeGreaterThanOrEqual(0.85);
  }
  // Switzerland: narrow lakes get a field even if they do not fill it halfway.
  const { plan, stats } = await generate('schweiz');
  expect(stats.waterFields).toBeGreaterThanOrEqual(10);
  expect(plan.terrain.filter((t) => t === 'sea')).toHaveLength(0);
});

test('North Sea coast: islands with ferry and place', async () => {
  const { plan } = await generate('nordsee');
  expect(plan.ferries.length).toBeGreaterThanOrEqual(1);
  expect(plan.ferries.length).toBeLessThanOrEqual(8);
  expect(names(plan)).toEqual(expect.arrayContaining(['Borkum', 'Helgoland', 'Emden']));
  // Both lines end on Heligoland; none passes the island from coast to coast.
  const helgoland = plan.places.find((p) => p.name === 'Helgoland')!.field;
  expect(plan.ferries.filter((f) => f.from === helgoland || f.to === helgoland)).toHaveLength(2);
});

test('known rivers and places are included', async () => {
  const [hamburg, sachsen, schweiz, israel] = await Promise.all(
    ['hamburg', 'saechsische-schweiz', 'schweiz', 'israel'].map((id) => generate(id)),
  );
  expect(hamburg!.stats.rivers).toEqual(expect.arrayContaining(['Elbe', 'Alster', 'Bille']));
  expect(names(hamburg!.plan)).toEqual(expect.arrayContaining(['Wandsbek', 'Harburg']));
  expect(sachsen!.stats.rivers).toEqual(expect.arrayContaining(['Elbe', 'Kirnitzsch']));
  expect(names(sachsen!.plan)).toEqual(expect.arrayContaining(['Pirna', 'Dresden', 'Aussig']));
  expect(schweiz!.stats.rivers).toEqual(expect.arrayContaining(['Rhein', 'Aare', 'Rhone']));
  expect(names(schweiz!.plan)).toEqual(expect.arrayContaining(['Bern', 'Zürich', 'Mailand']));
  expect(israel!.stats.rivers).toContain('Jordan');
  expect(names(israel!.plan)).toEqual(expect.arrayContaining(['Jerusalem', 'Tel Aviv', 'Kairo']));
});

test('Switzerland: railway valleys are free, the ridges between them hills', async () => {
  const { plan } = await generate('schweiz');
  const region = REGIONS.find((r) => r.id === 'schweiz')!;
  const projection = projectionOf(region);
  const terrainAt = (lat: number, lon: number) => {
    const { col, row } = fieldAt(toMm(projection, lonLatToWorld(lon, lat)));
    return plan.terrain[row * plan.cols + col];
  };
  const valleys = { Martigny: [46.1, 7.07], Sitten: [46.23, 7.36], Visp: [46.29, 7.88], Chur: [46.85, 9.53], Bellinzona: [46.19, 9.02], Sondrio: [46.17, 9.87], Interlaken: [46.69, 7.86] };
  const crests = { Finsteraarhorn: [46.54, 8.13], Matterhorn: [45.98, 7.66], Bernina: [46.38, 9.91], Adamello: [46.16, 10.5], Tödi: [46.81, 8.91] };
  for (const [name, [lat, lon]] of Object.entries(valleys)) expect([name, terrainAt(lat!, lon!)]).toEqual([name, 'land']);
  for (const [name, [lat, lon]] of Object.entries(crests)) expect([name, terrainAt(lat!, lon!)]).toEqual([name, 'hill']);
});

test('sliders take effect', async () => {
  const [flat, hilly, dry, wet, few] = await Promise.all([
    generate('schweiz', { hillDensity: 0 }),
    generate('schweiz', { hillDensity: 2 }),
    generate('schweiz', { riverDensity: 0 }),
    generate('schweiz', { riverDensity: 2 }),
    generate('schweiz', { numbers: 12, specials: false }),
  ]);
  expect(flat!.stats.hillShare).toBe(0);
  expect(hilly!.stats.hillShare).toBeGreaterThan(0.3);
  expect(dry!.stats.riverEdges).toBe(0);
  expect(wet!.stats.riverEdges).toBeGreaterThan(200);
  expect(few!.stats.numbers).toBe(12);
  expect(few!.plan.places.flatMap((p) => p.numbers)).toHaveLength(12);
});

test('further towns are dots without a number, can be turned off and have no influence on the game', async () => {
  const region = REGIONS.find((r) => r.id === 'schweiz')!;
  const home = [countriesIn(allLands(), region).find((c) => c.name === 'Schweiz')!.id];
  for (const [id, options] of [['nordsee', {}], ['hamburg', {}], ['schweiz', { home }]] as const) {
    const [on, off] = [await generate(id, options), await generate(id, { ...options, dots: false })];
    const dots = on.plan.places.filter((p) => p.kind === 'dot');
    expect(dots.length).toBeGreaterThanOrEqual(8);
    expect(dots.length).toBeLessThanOrEqual(16);
    expect(on.stats.dots).toBe(dots.length);
    expect(off.stats.dots).toBe(0);
    expect(on.plan.places.filter(inGame)).toEqual(off.plan.places);
    expect(on.plan.harbours).toEqual(off.plan.harbours);

    expect(dots.every((d) => d.numbers.length === 0 && !names(on.plan).includes(d.name))).toBe(true);
    for (const dot of dots) {
      for (const other of on.plan.places) {
        if (other === dot) continue;
        const apart = fieldDistance(parseField(dot.field), parseField(other.field));
        expect(apart).toBeGreaterThanOrEqual(other.kind === 'dot' ? 3 : 2);
      }
    }
    if ('home' in options) {
      const own = new Set(
        domesticSettlements(await dataOf(id), (await dataOf(id)).settlements, home).map((s) => s.name),
      );
      const abroad = dots.filter((d) => !own.has(d.name));
      expect(abroad.length).toBeGreaterThan(0);
      expect(abroad.length).toBeLessThan(dots.length);
      // Foreign towns lie beyond the border.
      const outside = beyond(on.plan);
      for (const { name, field } of abroad) expect(outside.has(field), name).toBe(true);
    }
  }
});

test('several numbers only for the most important towns', async () => {
  const several = async (id: string) =>
    Object.fromEntries(
      (await generate(id)).plan.places
        .filter((p) => p.numbers.length > 1)
        .map((p) => [p.name, p.numbers.length]),
    );
  expect(await several('hamburg')).toEqual({ Hamburg: 3 });
  expect(await several('nordsee')).toEqual({ Groningen: 2, Bremerhaven: 2 });
  expect(await several('saechsische-schweiz')).toEqual({});
  expect(await several('schweiz')).toMatchObject({ Bern: 2, Genf: 2, Zürich: 2 });
  expect(await several('israel')).toMatchObject({ Jerusalem: 2 });
});

test('abroad: only the chosen home countries can be built on', async () => {
  const region = REGIONS.find((r) => r.id === 'schweiz')!;
  const home = countriesIn(allLands(), region).find((c) => c.name === 'Schweiz')!.id;
  const { plan, stats } = await generate('schweiz', { home: [home] });
  const abroad = beyond(plan);
  expect(abroad.size).toBeGreaterThan(300);
  expect(stats.unreachable).toBe(0);
  expect(names(plan)).toContain('Bern');
  for (const p of plan.places.filter(inGame)) expect(abroad.has(p.field)).toBe(false);
  expect((await generate('schweiz')).plan.borders.size).toBe(0);
});

test('abroad: what counts is the country a town lies in, not its field', async () => {
  const region = REGIONS.find((r) => r.id === 'schweiz')!;
  const countries = countriesIn(allLands(), region);
  const idOf = (name: string) => countries.find((c) => c.name === name)!.id;
  const data = await dataOf('schweiz');
  const namesIn = (country: string) =>
    domesticSettlements(data, data.settlements, [idOf(country)]).map((s) => s.name);

  // The coarse country areas count Konstanz and Bad Säckingen as Switzerland.
  const german = ['Konstanz', 'Bad Säckingen', 'Lörrach', 'Weil am Rhein', 'Singen'];
  const swiss = ['Basel', 'Schaffhausen', 'Genf', 'Lugano'];
  expect(namesIn('Deutschland')).toEqual(expect.arrayContaining(german));
  expect(namesIn('Schweiz')).toEqual(expect.arrayContaining(swiss));
  expect(namesIn('Deutschland').filter((n) => swiss.includes(n))).toEqual([]);
  expect(namesIn('Schweiz').filter((n) => german.includes(n))).toEqual([]);

  for (const home of ['Deutschland', 'Schweiz', 'Frankreich', 'Österreich']) {
    const { plan } = await generate('schweiz', { home: [idOf(home)] });
    const own = new Set(namesIn(home));
    const towns = plan.places.filter((p) => p.kind === 'town').map((p) => p.name);
    expect(towns.length, home).toBeGreaterThan(0);
    expect(towns.filter((n) => !own.has(n)), home).toEqual([]);
  }
});

test('abroad: further places are loaded for the home if needed', async () => {
  const region = REGIONS.find((r) => r.id === 'schweiz')!;
  const countries = countriesIn(allLands(), region);
  const files = await readBundle(new URL('../fixtures/schweiz.kacheln.gz', import.meta.url).pathname);
  const requested = async (home: string[] | null) => {
    const urls: string[] = [];
    const services = {
      ...offlineServices(files),
      get: async (url: string) => {
        urls.push(url);
        return files.get(cacheName(url)) ?? null;
      },
    };
    await loadGeoData(region, services, { countries, home });
    return urls.filter((u) => u.includes(`/${tileZoom(region) + 1}/`) && u.endsWith('.pbf'));
  };
  expect(await requested(null)).toEqual([]);
  const austria = await requested([countries.find((c) => c.name === 'Österreich')!.id]);
  expect(austria.length).toBeGreaterThan(0);
  // Only where Austria lies: at the right edge.
  expect(austria.length).toBeLessThan(30);
});

test('with a home country, neighbouring countries are special destinations, home towns fill up', async () => {
  const region = REGIONS.find((r) => r.id === 'schweiz')!;
  const countries = countriesIn(allLands(), region);
  const home = countries.find((c) => c.name === 'Schweiz')!.id;
  const data = await dataOf('schweiz');
  const { plan, stats } = await generate('schweiz', { home: [home], neighbours: 'countries' });
  const specials = plan.places.filter((p) => p.kind === 'special');
  const neighbours = ['Deutschland', 'Frankreich', 'Italien', 'Österreich'];
  expect(specials.map((p) => p.name)).toEqual(expect.arrayContaining(neighbours));
  expect(specials).toHaveLength(6);
  // The substitute costs no dice number.
  expect(stats.numbers).toBe(36);
  const swiss = new Set(domesticSettlements(data, data.settlements, [home]).map((s) => s.name));
  for (const { name, field } of specials) {
    if (!neighbours.includes(name)) {
      expect(swiss, name).toContain(name);
      continue;
    }
    const { col, row } = parseField(field);
    const atBorder = [0, 1, 2, 3, 4, 5].some((d) => plan.borders.has(fieldEdge(col, row, d)));
    expect(atBorder, name).toBe(true);
  }
  expect(checkPlan(plan)).toEqual([]);

  // The default is important towns of these countries, each at the border in its direction.
  const cities = await generate('schweiz', { home: [home] });
  const goals = cities.plan.places.filter((p) => p.kind === 'special');
  expect(goals.map((p) => p.name)).toEqual(expect.arrayContaining(['Berlin', 'Paris', 'Rom', 'Wien']));
  expect(goals).toHaveLength(6);
  expect(cities.stats.numbers).toBe(36);
  const at = (name: string) => parseField(goals.find((p) => p.name === name)!.field);
  expect(at('Paris').col).toBeLessThan(at('Berlin').col);
  expect(at('Berlin').col).toBeLessThan(at('Wien').col);
  expect(at('Berlin').row).toBeLessThan(at('Rom').row);
  expect(checkPlan(cities.plan)).toEqual([]);

  // Without a home country they stay towns.
  expect(names((await generate('schweiz')).plan)).not.toContain('Italien');
});

test('neighbouring countries count just beyond the plan edge too and spread all round', () => {
  const frame = { lat: 51.2, lon: 10.3, metersPerField: 38_000, cols: 32, rows: 24 };
  const countries = countriesIn(allLands(), frame);
  const nameOf = (id: string) => countries.find((c) => c.id === id)!.name;
  const home = countries.find((c) => c.name === 'Deutschland')!.id;
  const board = createBoard(frame.cols, frame.rows);
  const own = new Map(countries.flatMap(({ id, fields }) => fields.map((field) => [field, id] as const)));
  const countryOf = board.center.map((_, f) => own.get(fieldKey(f % frame.cols, Math.floor(f / frame.cols)))!);
  const borders = borderFields(
    board,
    countries,
    [home],
    (f) => countryOf[f] === home,
    (f) => countryOf[f] !== home,
    countryOf,
  );
  // Denmark only begins north of the plan.
  expect([...borders.keys()].map(nameOf).sort((a, b) => a.localeCompare(b, 'de'))).toEqual([
    'Belgien', 'Dänemark', 'Frankreich', 'Luxemburg', 'Niederlande', 'Österreich', 'Polen', 'Schweiz', 'Tschechien',
  ]);

  const goalOf = (id: string) => ({ name: nameOf(id), at: null });
  const chosen = neighbourSpecials(board, borders, goalOf, [], 6);
  expect(chosen.map((s) => s.name).sort((a, b) => a.localeCompare(b, 'de'))).toEqual([
    'Dänemark', 'Frankreich', 'Niederlande', 'Österreich', 'Polen', 'Tschechien',
  ]);
  // Important places keep their field as long as the border leaves room elsewhere.
  const poland = chosen.find((s) => s.name === 'Polen')!.field;
  const moved = neighbourSpecials(board, borders, goalOf, [poland], 6).find((s) => s.name === 'Polen')!;
  expect(moved.field).not.toBe(poland);
});

test('Germany example: all numbers, towns near the border by their country', () => {
  const file = new URL('../../beispiele/deutschland.dampfross.json', import.meta.url);
  const plan = parsePlan(readFileSync(file, 'utf8'));
  const towns = plan.places.filter((p) => p.kind === 'town');
  expect(towns.flatMap((p) => p.numbers).sort()).toEqual([...TOWN_NUMBERS]);
  expect(towns.map((p) => p.name)).toEqual(expect.arrayContaining(['Saarbrücken', 'Passau']));
  const specials = plan.places.filter((p) => p.kind === 'special').map((p) => p.name);
  expect(specials.sort((a, b) => a.localeCompare(b, 'de'))).toEqual([
    'Amsterdam', 'Kopenhagen', 'Paris', 'Prag', 'Warschau', 'Wien',
  ]);
  for (const foreign of ['Stettin', 'Straßburg', 'Basel', 'Salzburg', 'Mülhausen']) {
    expect(towns.map((p) => p.name)).not.toContain(foreign);
  }
  expect(checkPlan(plan)).toEqual([]);
});

test('the Germany example is A3 portrait with at least 400 home fields', () => {
  const file = new URL('../../beispiele/deutschland.dampfross.json', import.meta.url);
  const plan = parsePlan(readFileSync(file, 'utf8'));
  expect([plan.cols, plan.rows]).toEqual([22, 34]);
  const home = countriesIn(allLands(), { ...plan.geo!, cols: plan.cols, rows: plan.rows }).find((c) => c.id === '276')!;
  const play = [...home.fields].filter((key) => {
    const [col, row] = key.split(',').map(Number) as [number, number];
    const inside = col >= 0 && row >= 0 && col < plan.cols && row < plan.rows;
    return inside && ['land', 'hill'].includes(plan.terrain[row * plan.cols + col]!);
  });
  expect(play.length).toBeGreaterThanOrEqual(400);
});

test('with all sources the plan fits at full size on one A3 sheet', async () => {
  const { plan } = await generate('nordsee');
  const all = { elevation: true, borders: true };
  // All of Europe touches most territories with a credit of their own for the heights.
  const europe = { lat: 54, lon: 10, metersPerField: 100_000, cols: 32, rows: 24 };
  for (const frame of [...REGIONS, europe]) {
    const sources = planSources(frame, all);
    const layout = layoutPages({ ...plan, title: 'Nordseeküste', sources }, { paper: 'A3', fit: false });
    expect(pageCount(layout), JSON.stringify(frame)).toBe(1);
  }
});

test('without elevation data a plan without hills is created, with a note', async () => {
  const data = await dataOf('israel');
  const { stats, notes } = generatePlan({ ...data, elevation: null }, DEFAULT_OPTIONS);
  expect(stats.hillShare).toBe(0);
  expect(notes.join()).toMatch(/Höhendaten/);
});

test('loading errors are reported understandably, cancelling ends loading', async () => {
  const region = REGIONS[0]!;
  await expect(loadGeoData(region, offlineServices(new Map()))).rejects.toThrow(/Internetverbindung/);
  const broken = new Map([[cacheName(TILEJSON_URL), new TextEncoder().encode('kaputt')]]);
  await expect(loadGeoData(region, offlineServices(broken))).rejects.toThrow(/OpenFreeMap/);
  const signal = AbortSignal.abort();
  await expect(loadGeoData(region, offlineServices(new Map()), { signal })).rejects.toThrow(
    expect.objectContaining({ name: 'AbortError' }),
  );
});

test('the generator takes over fixed hills and rivers unchanged', async () => {
  const data = await dataOf('israel');
  const first = generatePlan(data, DEFAULT_OPTIONS).plan;
  const hills = first.terrain.map((_, f) => f % 7 === 0);
  const rivers = [...first.rivers].slice(0, 12);
  const wet = first.terrain.findIndex((t) => t === 'sea');
  const atSea = fieldEdge(wet % first.cols, Math.floor(wet / first.cols), 1);
  const { plan } = generatePlan(data, { ...DEFAULT_OPTIONS, hillDensity: 0 }, { hills, rivers: [...rivers, atSea] });
  expect(plan.terrain.map((t) => t === 'hill')).toEqual(
    first.terrain.map((t, f) => (t === 'land' || t === 'hill') && hills[f]),
  );
  expect(plan.rivers).toEqual(new Set(rivers));
});
