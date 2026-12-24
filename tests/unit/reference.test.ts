/** Generator an den fünf Referenzgegenden mit gespeicherten Kartendaten, ohne Netz. */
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

/** Landfelder jenseits der Grenze: ohne Landverbindung zu einem Ort. */
function beyond(plan: Plan): Set<FieldKey> {
  const { masses } = landAreas(plan);
  const towns = new Set(plan.places.filter(inGame).map((p) => p.field));
  const keys = masses.map((mass) => mass.map((f) => fieldKey(f % plan.cols, Math.floor(f / plan.cols))));
  return new Set(keys.filter((mass) => !mass.some((f) => towns.has(f))).flat());
}

/** Zahl der Kanten je zusammenhängendem Flussnetz. */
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
  test('hält die Mindestwerte ein', async () => {
    const { plan, stats, notes } = await generate(id);
    expect(plan.terrain).toHaveLength(32 * 24);
    expect(notes).toEqual([]);
    expect(stats.numbers).toBe(36);
    // Höchstens eine Stadt mit drei und vier mit zwei Nummern, also mindestens 30 Orte.
    expect(stats.towns).toBeGreaterThanOrEqual(30);
    const sizes = plan.places.filter((p) => p.kind === 'town').map((p) => p.numbers.length);
    expect(sizes.filter((n) => n === 3).length).toBeLessThanOrEqual(1);
    expect(sizes.filter((n) => n === 2).length).toBeLessThanOrEqual(4);
    expect(stats.specials).toBe(6);
    expect(stats.unreachable).toBe(0);
    // Hügel nach echter Höhe: im Flachland fast keine, im Gebirge höchstens rund ein Drittel.
    const flat = id === 'hamburg' || id === 'nordsee';
    expect(stats.hillShare).toBeGreaterThanOrEqual(flat ? 0 : 0.1);
    expect(stats.hillShare).toBeLessThanOrEqual(flat ? 0.05 : 0.35);
    expect(stats.largestHillGroup).toBeLessThanOrEqual(MAX_HILL_GROUP);
    expect(stats.coastMatch).toBeGreaterThanOrEqual(0.95);
    expect(stats.mouths.missed).toEqual([]);
    expect(Math.min(...riverSizes(plan))).toBeGreaterThanOrEqual(2);
  });

  test('ist im Editor unverändert gültig', async () => {
    const { plan } = await generate(id);
    expect(replacePlan(plan).apply(createPlan(3, 3))).toBe(plan);
    expect(brokenFerries(plan)).toEqual([]);
    expect(parsePlan(serializePlan(plan))).toEqual(plan);

    const numbers = plan.places.filter((p) => p.kind === 'town').flatMap((p) => p.numbers);
    expect(numbers.sort()).toEqual([...TOWN_NUMBERS]);
    expect(new Set(plan.places.map((p) => p.field)).size).toBe(plan.places.length);
    for (const p of plan.places) expect(['land', 'hill']).toContain(terrainOf(plan, p.field));
    // Frisch erzeugt meldet der Spielbarkeits-Check nichts, auch keine Warnungen.
    expect(checkPlan(plan)).toEqual([]);
  });

  test('schreibt nur Namen, die die Schrift enthält', async () => {
    const { plan } = await generate(id);
    const chars = [...new Set(plan.places.map((p) => p.name).join('').toUpperCase())];
    expect(chars.filter((char) => !font.hasGlyphForCodePoint(char.codePointAt(0)!))).toEqual([]);
  });
});

test('gleiche Eingaben ergeben denselben Plan', async () => {
  const [a, b] = await Promise.all([generate('nordsee'), generate('nordsee')]);
  expect(serializePlan(a.plan)).toBe(serializePlan(b.plan));
});

test('Wasserfelder stimmen, wo es offenes Wasser gibt', async () => {
  for (const id of ['hamburg', 'nordsee', 'israel']) {
    expect((await generate(id)).stats.waterMatch).toBeGreaterThanOrEqual(0.85);
  }
  // Schweiz: Schmale Seen bekommen ein Feld, auch wenn sie es nicht zur Hälfte füllen.
  const { plan, stats } = await generate('schweiz');
  expect(stats.waterFields).toBeGreaterThanOrEqual(10);
  expect(plan.terrain.filter((t) => t === 'sea')).toHaveLength(0);
});

test('Nordseeküste: Inseln mit Fähre und Ort', async () => {
  const { plan } = await generate('nordsee');
  expect(plan.ferries.length).toBeGreaterThanOrEqual(1);
  expect(plan.ferries.length).toBeLessThanOrEqual(8);
  expect(names(plan)).toEqual(expect.arrayContaining(['Borkum', 'Helgoland', 'Emden']));
  // Beide Linien enden auf Helgoland; keine fährt an der Insel vorbei von Küste zu Küste.
  const helgoland = plan.places.find((p) => p.name === 'Helgoland')!.field;
  expect(plan.ferries.filter((f) => f.from === helgoland || f.to === helgoland)).toHaveLength(2);
});

test('Bekannte Flüsse und Orte sind dabei', async () => {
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

test('Schweiz: Bahntäler sind frei, die Grate dazwischen Hügel', async () => {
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

test('Regler wirken', async () => {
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

test('Weitere Städte sind Punkte ohne Nummer, abwählbar und ohne Einfluss auf das Spiel', async () => {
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
      // Fremde Städte liegen jenseits der Grenze.
      const outside = beyond(on.plan);
      for (const { name, field } of abroad) expect(outside.has(field), name).toBe(true);
    }
  }
});

test('Mehrere Nummern nur für die bedeutendsten Städte', async () => {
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

test('Ausland: nur die gewählten Heimatländer sind bebaubar', async () => {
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

test('Ausland: Es zählt, in welchem Land eine Stadt liegt, nicht ihr Feld', async () => {
  const region = REGIONS.find((r) => r.id === 'schweiz')!;
  const countries = countriesIn(allLands(), region);
  const idOf = (name: string) => countries.find((c) => c.name === name)!.id;
  const data = await dataOf('schweiz');
  const namesIn = (country: string) =>
    domesticSettlements(data, data.settlements, [idOf(country)]).map((s) => s.name);

  // Die groben Länderflächen rechnen Konstanz und Bad Säckingen zur Schweiz.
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

test('Ausland: für die Heimat werden bei Bedarf weitere Orte nachgeladen', async () => {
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
  // Nur dort, wo Österreich liegt: am rechten Rand.
  expect(austria.length).toBeLessThan(30);
});

test('Mit Heimatland sind Nachbarländer Sonderziele, Städte der Heimat füllen auf', async () => {
  const region = REGIONS.find((r) => r.id === 'schweiz')!;
  const countries = countriesIn(allLands(), region);
  const home = countries.find((c) => c.name === 'Schweiz')!.id;
  const data = await dataOf('schweiz');
  const { plan, stats } = await generate('schweiz', { home: [home], neighbours: 'countries' });
  const specials = plan.places.filter((p) => p.kind === 'special');
  const neighbours = ['Deutschland', 'Frankreich', 'Italien', 'Österreich'];
  expect(specials.map((p) => p.name)).toEqual(expect.arrayContaining(neighbours));
  expect(specials).toHaveLength(6);
  // Der Ersatz kostet keine Würfelnummer.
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

  // Vorgabe sind wichtige Städte dieser Länder, jede an der Grenze in ihrer Richtung.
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

  // Ohne Heimatland bleiben es Städte.
  expect(names((await generate('schweiz')).plan)).not.toContain('Italien');
});

test('Nachbarländer zählen auch knapp hinter dem Planrand und verteilen sich rundum', () => {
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
  // Dänemark beginnt erst nördlich des Plans.
  expect([...borders.keys()].map(nameOf).sort((a, b) => a.localeCompare(b, 'de'))).toEqual([
    'Belgien', 'Dänemark', 'Frankreich', 'Luxemburg', 'Niederlande', 'Österreich', 'Polen', 'Schweiz', 'Tschechien',
  ]);

  const goalOf = (id: string) => ({ name: nameOf(id), at: null });
  const chosen = neighbourSpecials(board, borders, goalOf, [], 6);
  expect(chosen.map((s) => s.name).sort((a, b) => a.localeCompare(b, 'de'))).toEqual([
    'Dänemark', 'Frankreich', 'Niederlande', 'Österreich', 'Polen', 'Tschechien',
  ]);
  // Wichtige Orte behalten ihr Feld, solange die Grenze anderswo Platz lässt.
  const poland = chosen.find((s) => s.name === 'Polen')!.field;
  const moved = neighbourSpecials(board, borders, goalOf, [poland], 6).find((s) => s.name === 'Polen')!;
  expect(moved.field).not.toBe(poland);
});

test('Beispiel Deutschland: alle Nummern, grenznahe Städte nach ihrem Land', () => {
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

test('mit allen Quellen passt der Plan in voller Größe auf ein A3-Blatt', async () => {
  const { plan } = await generate('nordsee');
  const all = { elevation: true, borders: true };
  // Ganz Europa berührt die meisten Gebiete mit eigener Angabe zu den Höhen.
  const europe = { lat: 54, lon: 10, metersPerField: 100_000, cols: 32, rows: 24 };
  for (const frame of [...REGIONS, europe]) {
    const sources = planSources(frame, all);
    const layout = layoutPages({ ...plan, title: 'Nordseeküste', sources }, { paper: 'A3', fit: false });
    expect(pageCount(layout), JSON.stringify(frame)).toBe(1);
  }
});

test('ohne Höhendaten entsteht ein Plan ohne Hügel mit Hinweis', async () => {
  const data = await dataOf('israel');
  const { stats, notes } = generatePlan({ ...data, elevation: null }, DEFAULT_OPTIONS);
  expect(stats.hillShare).toBe(0);
  expect(notes.join()).toMatch(/Höhendaten/);
});

test('Ladefehler werden verständlich gemeldet, Abbruch beendet das Laden', async () => {
  const region = REGIONS[0]!;
  await expect(loadGeoData(region, offlineServices(new Map()))).rejects.toThrow(/Internetverbindung/);
  const broken = new Map([[cacheName(TILEJSON_URL), new TextEncoder().encode('kaputt')]]);
  await expect(loadGeoData(region, offlineServices(broken))).rejects.toThrow(/OpenFreeMap/);
  const signal = AbortSignal.abort();
  await expect(loadGeoData(region, offlineServices(new Map()), { signal })).rejects.toThrow(
    expect.objectContaining({ name: 'AbortError' }),
  );
});

test('feststehende Hügel und Flüsse übernimmt der Generator unverändert', async () => {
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
