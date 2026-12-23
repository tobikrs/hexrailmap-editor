/** Bausteine des Generators an kleinen, von Hand gebauten Daten. */
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { boardSize, edgeMidpoint, edgeVertices, fieldCenter, vertexFields, vertexPoint, type Point } from '../../src/core/hex.ts';
import type { Terrain } from '../../src/core/plan.ts';
import { countriesIn, type WorldAtlas } from '../../src/geo/borders.ts';
import { createBoard, fieldDistances, groupFields } from '../../src/geo/generate/board.ts';
import { buildCourses } from '../../src/geo/generate/courses.ts';
import { hillsOnBoard, HillMap, hillThreshold, MAX_HILL_GROUP, steepClimb, type FieldRelief } from '../../src/geo/generate/hills.ts';
import { generatePlan } from '../../src/geo/generate/index.ts';
import { chooseTowns, shareNumbers, type Spot } from '../../src/geo/generate/places.ts';
import { buildRaster } from '../../src/geo/generate/raster.ts';
import { layRivers } from '../../src/geo/generate/rivers.ts';
import { DEFAULT_OPTIONS, type GeoData, type Waterway } from '../../src/geo/generate/types.ts';
import { shapeCoast } from '../../src/geo/generate/water.ts';
import { largeRiversIn, rankFor } from '../../src/geo/large-rivers.ts';
import {
  frameCorners,
  frameRect,
  lonLatToWorld,
  projectionOf,
  tilesIn,
  toMm,
  toWorld,
  worldToLonLat,
  type Frame,
} from '../../src/geo/mercator.ts';
import { placeName } from '../../src/geo/names.ts';
import { planSources } from '../../src/geo/sources.ts';
import { clipLine, mergeSettlements } from '../../src/geo/tiles.ts';

const frame: Frame = { lat: 47, lon: 8, metersPerField: 10_000, cols: 32, rows: 24 };
const everywhere = { left: -1e4, top: -1e4, right: 1e4, bottom: 1e4 };
const box = (x1: number, y1: number, x2: number, y2: number): Point[] => [
  { x: x1, y: y1 },
  { x: x2, y: y1 },
  { x: x2, y: y2 },
  { x: x1, y: y2 },
];

describe('Projektion', () => {
  test('Hin- und Rückweg, Mittelpunkt und Maßstab', () => {
    const { lon, lat } = worldToLonLat(lonLatToWorld(13.4, 52.5));
    expect(lon).toBeCloseTo(13.4, 9);
    expect(lat).toBeCloseTo(52.5, 9);
    const p = projectionOf(frame);
    const { width, height } = boardSize(32, 24);
    const center = toMm(p, lonLatToWorld(8, 47));
    expect(center.x).toBeCloseTo(width / 2, 6);
    expect(center.y).toBeCloseTo(height / 2, 6);
    expect(toMm(p, toWorld(p, { x: 12, y: 34 })).y).toBeCloseTo(34, 6);
    // 0,1 Grad Länge auf 47 Grad Breite sind rund 7,59 km.
    const east = toMm(p, lonLatToWorld(8.1, 47));
    expect(((east.x - center.x) / 12) * 10).toBeCloseTo(7.59, 1);
  });

  test('Rahmen und Kacheln', () => {
    const { west, east, south, north } = frameCorners(frame);
    expect((west + east) / 2).toBeCloseTo(8, 6);
    expect(south).toBeLessThan(47);
    expect(north).toBeGreaterThan(47);
    const rect = frameRect(frame);
    for (const { x, y, z } of tilesIn(rect, 8)) {
      expect(x / 2 ** z).toBeLessThan(rect.right);
      expect((y + 1) / 2 ** z).toBeGreaterThan(rect.top);
    }
    // Über die Datumsgrenze hinweg bleibt der Bereich zusammenhängend.
    const pacific = tilesIn(frameRect({ ...frame, lon: 179.9, lat: 0 }), 8);
    expect(Math.max(...pacific.map((t) => t.x))).toBeGreaterThanOrEqual(256);
  });
});

test('Namen: deutsch vor lateinisch, keine fremden Schriften', () => {
  expect(placeName({ name: 'Praha', 'name:de': 'Prag' })).toBe('Prag');
  expect(placeName({ name: 'חיפה', 'name:latin': 'Haifa' })).toBe('Haifa');
  expect(placeName({ name: 'חיפה' })).toBeNull();
  expect(placeName({ name: 'Leer (Ostfriesland)' })).toBe('Leer');
  expect(placeName({ name: 'Bozen/Bolzano' })).toBe('Bozen');
  expect(placeName({ name: '66' })).toBeNull();
  expect(placeName({ name: 'Al ’Īsāwīyah' })).toBe('Al Īsāwīyah');
  expect(placeName({ name: 'Ma‘an', 'name:latin': 'Ḥamāh' })).toBe('Hamāh');
});

test('Linien werden an der Kachel abgeschnitten', () => {
  const rect = { left: 0, top: 0, right: 10, bottom: 10 };
  const line = [{ x: -5, y: 5 }, { x: 15, y: 5 }, { x: 15, y: 8 }, { x: 5, y: 8 }];
  expect(clipLine(line, rect)).toEqual([
    [{ x: 0, y: 5 }, { x: 10, y: 5 }],
    [{ x: 10, y: 8 }, { x: 5, y: 8 }],
  ]);
});

test('derselbe Ort aus mehreren Kacheln zählt einmal', () => {
  const place = { name: 'Aa', kind: 'town', capital: false, at: { x: 11.9, y: 5 } } as const;
  const merged = mergeSettlements(
    [{ ...place, rank: 12, detail: 0.5 }],
    [{ ...place, at: { x: 12.1, y: 5 }, rank: 7, detail: -2 }, { ...place, at: { x: 90, y: 5 }, rank: 3, detail: 0 }],
  );
  expect(merged).toHaveLength(2);
  expect(merged[0]).toMatchObject({ rank: 7, detail: -2 });
});

describe('Küste', () => {
  const board = createBoard(12, 10);
  const coastOf = (rings: Point[][], kind: 'ocean' | 'lake' = 'ocean', settled: number[] = []) =>
    shapeCoast(board, buildRaster(12, 10, [{ kind, rings, clip: everywhere }]), settled);
  const count = (terrain: readonly Terrain[], t: Terrain) => terrain.filter((x) => x === t).length;

  test('Felder ab der Hälfte Wasser werden Meer', () => {
    const { terrain } = coastOf([box(-50, -50, 72, 300)]);
    expect(terrain[0]).toBe('sea');
    expect(terrain[11]).toBe('land');
    expect(Math.abs(count(terrain, 'sea') - 57)).toBeLessThanOrEqual(5);
  });

  test('eine kleine Insel behält ein Feld und bleibt vom Festland getrennt', () => {
    // Insel von 6 × 8 mm, kleiner als ein halbes Feld, mitten im Wasser.
    const { terrain, landOf } = coastOf([box(-50, -50, 100, 300), box(44, 50, 50, 58)]);
    const masses = groupFields(board, (f) => terrain[f] === 'land').groups;
    expect(masses).toHaveLength(2);
    expect(Math.min(...masses.map((m) => m.length))).toBe(1);
    expect(new Set(landOf).size).toBe(3);
  });

  test('ein schmaler See bekommt mindestens ein Feld', () => {
    const { terrain } = coastOf([box(30, 60, 90, 63)], 'lake');
    expect(count(terrain, 'lake')).toBeGreaterThanOrEqual(1);
    expect(count(terrain, 'sea')).toBe(0);
  });

  test('ein breiter Fluss am Meer folgt ihm oder bleibt auf Wunsch Binnenwasser', () => {
    const raster = buildRaster(12, 10, [
      { kind: 'ocean', rings: [box(-50, -50, 40, 300)], clip: everywhere },
      { kind: 'river', rings: [box(40, 40, 110, 65)], clip: everywhere },
    ]);
    expect(count(shapeCoast(board, raster).terrain, 'lake')).toBe(0);
    const { terrain } = shapeCoast(board, raster, [], true);
    expect(count(terrain, 'lake')).toBeGreaterThan(6);
    expect(terrain[4 * 12]).toBe('sea');
  });

  test('eine schmale Landbrücke bleibt begehbar', () => {
    // Zwei Landhälften, verbunden durch einen 5 mm breiten Damm.
    const { terrain } = coastOf([box(60, -50, 84, 50), box(60, 55, 84, 300)]);
    expect(groupFields(board, (f) => terrain[f] === 'land').groups).toHaveLength(1);
  });
});

describe('Große Flüsse aus der Liste', () => {
  test('Rang nach Maßstab, nah dran gelten die Kacheln', () => {
    expect([200, 106, 38, 19, 12, 9].map(rankFor)).toEqual([5, 6, 7, 8, 10, 10]);
    expect(rankFor(8.9)).toBeNull();
  });

  const names = async (part: Partial<Frame>) => {
    const { rank, rivers } = (await largeRiversIn({ ...frame, ...part }))!;
    return new Set(rivers.filter((r) => r.rank <= rank).map((r) => r.name));
  };
  test('Europa zeigt nur die großen, Deutschland auch Weser und Mosel', async () => {
    const europe = await names({ lat: 50.5, lon: 12, metersPerField: 106_000 });
    for (const river of ['Rhine', 'Elbe', 'Danube']) expect(europe).toContain(river);
    expect(europe).not.toContain('Weser');
    expect(await names({ lat: 51.2, lon: 10.3, metersPerField: 38_000 })).toContain('Weser');
    expect(await largeRiversIn({ ...frame, metersPerField: 1300 })).toBeNull();
  });

  test('ein Fluss, der kurz vor dem Meer endet, geht bis ans Wasser weiter', () => {
    const board = createBoard(16, 12);
    const terrain = board.center.map((c): Terrain => (c.y > 100 ? 'sea' : 'land'));
    const reaches = (end: number) => {
      const { edges } = layRivers({
        board,
        terrain,
        courses: [],
        large: { rank: 5, rivers: [{ rank: 5, name: 'Strom', points: [{ x: 90, y: 5 }, { x: 90, y: end }] }] },
        density: 1,
        waterShare: terrain.map((t) => (t === 'sea' ? 1 : 0)),
        country: terrain.map(() => null),
        nearWater: () => false,
      });
      const atSea = (v: string) =>
        vertexFields(v).some((f) => terrain[f.row * board.cols + f.col] === 'sea');
      return [...edges].flatMap(edgeVertices).some(atSea);
    };
    expect(reaches(75)).toBe(true);
    // Weit im Landesinneren versickert er.
    expect(reaches(40)).toBe(false);
  });

  test('beim Verschieben um ganze Felder bleiben die Kanten gleich', () => {
    const board = createBoard(20, 16);
    const terrain = board.center.map((): Terrain => 'land');
    const line = (dx: number, dy: number) =>
      [[-40, 30], [50, 60], [90, 40], [130, 120], [260, 150]].map(([x, y]) => ({ x: x! + dx, y: y! + dy }));
    const lay = (dx: number, dy: number, extra: Partial<Parameters<typeof layRivers>[0]> = {}) =>
      layRivers({
        board,
        terrain,
        courses: [],
        large: { rank: 5, rivers: [{ rank: 5, name: 'Strom', points: line(dx, dy) }, { rank: 6, name: 'Bach', points: [{ x: 10, y: 150 }, { x: 60, y: 150 }] }] },
        density: 1,
        waterShare: terrain.map(() => 0),
      country: terrain.map(() => null),
        nearWater: () => false,
        ...extra,
      }).edges;
    // Zwei Reihen und drei Felder weiter.
    const down = fieldCenter(0, 2).y - fieldCenter(0, 0).y;
    const middles = (edges: ReadonlySet<string>, dx: number, dy: number) =>
      new Set(
        [...edges]
          .map((e) => edgeMidpoint(e))
          .map((p) => ({ x: p.x - dx, y: p.y - dy }))
          .filter((p) => p.x > 5 && p.x < 190 && p.y > 5 && p.y < 130)
          .map((p) => `${Math.round(p.x)},${Math.round(p.y)}`),
      );
    const here = middles(lay(0, 0), 0, 0);
    expect(here.size).toBeGreaterThan(20);
    expect(middles(lay(36, down), 36, down)).toEqual(here);
    // Doppelte Dichte nimmt zwei Ränge mehr dazu, halbe zwei weniger.
    expect(lay(0, 0, { density: 2 }).size).toBeGreaterThan(lay(0, 0).size);
    expect(lay(0, 0, { density: 0.5 }).size).toBe(0);
  });
});

describe('Hügel nach echter Höhe', () => {
  /** Welliges Gebirge: Täler und Rücken in zwei Richtungen, `scale` staucht alle Höhen. */
  const mountains = (scale: number) => (col: number, row: number): FieldRelief => {
    const { x, y } = fieldCenter(col, row);
    const wave = Math.sin(x / 23) + Math.cos(y / 31) + 0.5 * Math.sin((x + y) / 11);
    const [height, range] = [scale * (1000 + 300 * wave), scale * (200 + 60 * wave)];
    return { height, range, floor: height - range / 2, land: true };
  };
  const onBoard = (board: ReturnType<typeof createBoard>, relief: (col: number, row: number) => FieldRelief, density = 1, meters = 2000) =>
    hillsOnBoard(
      board,
      board.center.map((_, f) => relief(f % board.cols, Math.floor(f / board.cols))),
      meters,
      density,
    );
  const board = createBoard(32, 24);

  test('Gebirge bekommt Gruppen mit Pässen, keine über der Höchstgröße', () => {
    const hills = onBoard(board, mountains(1));
    expect(hills.size / board.size).toBeGreaterThan(0.12);
    // Reines Gebirge ohne Ebene: Knapp die Hälfte darf Hügel sein, der Rest sind Täler und Pässe.
    expect(hills.size / board.size).toBeLessThan(0.5);
    const { groups } = groupFields(board, (f) => hills.has(f));
    expect(groups.length).toBeGreaterThan(5);
    expect(Math.max(...groups.map((g) => g.length))).toBeLessThanOrEqual(MAX_HILL_GROUP);
  });

  test('Flachland bleibt ganz ohne Hügel, auch wenn es Unterschiede gibt', () => {
    expect(onBoard(board, mountains(0.05)).size).toBe(0);
    expect(onBoard(board, () => ({ height: 0, range: 0, floor: 0, land: false })).size).toBe(0);
  });

  test('Täler zwischen Graten bleiben als schmale Wege frei', () => {
    // Alle vier Reihen ein Tal, dazwischen steigen drei Reihen steil an. Jedes Feld ist für sich schroff.
    const ridges = (climb: number) => (col: number, row: number): FieldRelief => {
      const summit = 1 + 0.2 * Math.sin(col / 1.3);
      const floor = 500 + [0, climb, 1.5 * climb, climb][row % 4]! * summit;
      return { height: floor + 600, range: 1200, floor, land: true };
    };
    const hills = onBoard(board, ridges(400), 1, 10_000);
    const inRow = (row: number) => [...hills].filter((f) => Math.floor(f / board.cols) === row).length;
    for (const valley of [4, 8, 12, 16]) expect(inRow(valley)).toBe(0);
    for (const crest of [6, 10, 14]) expect(inRow(crest)).toBeGreaterThan(board.cols * 0.7);
    const { groups } = groupFields(board, (f) => hills.has(f));
    expect(Math.max(...groups.map((g) => g.length))).toBeLessThanOrEqual(MAX_HILL_GROUP);
  });

  test('zu viel Anstieg heißt: mehr als 3 % auf einer Feldbreite, mit Grenzen', () => {
    expect([1000, 2000, 6000, 20_000].map(steepClimb)).toEqual([80, 80, 180, 300]);
  });

  test('der Regler verschiebt die Menge', () => {
    const [few, usual, many] = [0.5, 1, 2].map((density) => onBoard(board, mountains(1), density).size);
    expect(few).toBeLessThan(usual!);
    expect(many).toBeGreaterThan(usual!);
  });

  test('ein Feld bleibt Hügel, egal in welcher Reihenfolge und von welchem Ausschnitt aus gefragt wird', () => {
    const map = () => new HillMap(mountains(1), () => 2000);
    const [a, b] = [map(), map()];
    const fields = Array.from({ length: 400 }, (_, i) => [i % 20, Math.floor(i / 20)] as const);
    const first = fields.map(([c, r]) => a.isHill(c, r));
    b.isHill(-30, 44);
    expect(fields.toReversed().map(([c, r]) => b.isHill(c, r)).toReversed()).toEqual(first);
  });

  test('die Schwelle wächst mit dem Maßstab', () => {
    expect(hillThreshold(1000)).toBe(35);
    expect(hillThreshold(8000)).toBe(70);
    expect(hillThreshold(200_000)).toBe(350);
  });
});

test('Wege über eine Fähre', () => {
  const board = createBoard(5, 1);
  const land = new Set([0, 1, 3, 4]);
  expect(fieldDistances(board, [0], (f) => land.has(f))[4]).toBe(Infinity);
  expect(fieldDistances(board, [0], (f) => land.has(f), [{ from: 1, to: 3, cost: 2 }])[4]).toBe(4);
});

describe('Flüsse', () => {
  const river = (name: string, ...points: [number, number][]): Waterway => ({
    name,
    kind: 'river',
    intermittent: false,
    points: points.map(([x, y]) => ({ x, y })),
  });

  test('Stücke werden verbunden, auch wenn der Name wechselt', () => {
    const courses = buildCourses([
      river('Labe', [60, 0], [60, 40]),
      river('Elbe', [60, 80], [60, 120]),
      river('Elbe', [60, 40], [60, 80]),
    ]);
    expect(courses).toHaveLength(1);
    expect(courses[0]).toMatchObject({ name: 'Elbe' });
    expect(courses[0]!.length).toBeCloseTo(120, 0);
    expect(courses[0]!.points.at(-1)).toEqual({ x: 60, y: 120 });
  });

  test('Nebenfluss trifft den Hauptfluss, die Mündung liegt am Wasser', () => {
    const board = createBoard(16, 12);
    const terrain = board.center.map((c): Terrain => (c.y > 100 ? 'sea' : 'land'));
    const { edges, names, mouths } = layRivers({
      board,
      terrain,
      courses: buildCourses([
        river('Haupt', [100, -10], [100, 60], [90, 105]),
        river('Neben', [10, 30], [60, 40], [100, 50]),
      ]),
      large: null,
      density: 1,
      waterShare: terrain.map(() => 0),
      country: terrain.map(() => null),
      nearWater: (p) => p.y > 90,
    });
    expect(names).toEqual(['Haupt', 'Neben']);
    expect(mouths).toEqual({ expected: 1, reached: 1, missed: [] });

    const degree = new Map<string, number>();
    for (const edge of edges) for (const v of edge.split('|')) degree.set(v, (degree.get(v) ?? 0) + 1);
    // Ein Netz mit einer Einmündung und drei Enden: Planrand, Quelle, Meer.
    expect([...degree.values()].filter((d) => d === 3)).toHaveLength(1);
    const ends = [...degree].filter(([, d]) => d === 1).map(([v]) => v);
    expect(ends).toHaveLength(3);
    const lowest = ends.sort((a, b) => vertexPoint(b).y - vertexPoint(a).y)[0]!;
    expect(vertexFields(lowest).some((f) => terrain[f.row * 16 + f.col] === 'sea')).toBe(true);
  });
});

test('Zahl der Nummern richtet sich nach Rang und Abstand zur nächsten Stadt', () => {
  const share = (cities: [name: string, rank: number, capital?: boolean][], numbers = 36) => {
    const spot = (name: string, kind: 'city' | 'town', rank: number, capital = false): Spot => ({
      settlement: { name, kind, rank, detail: 0, capital, at: { x: 0, y: 0 } },
      field: 0,
      value: 0,
    });
    const towns = Array.from({ length: 36 - cities.length }, (_, i) => spot(`Ort ${i}`, 'town', 11));
    const all = shareNumbers([...cities.map(([n, r, c]) => spot(n, 'city', r, c)), ...towns], numbers);
    expect(all.reduce((sum, s) => sum + s.count, 0)).toBe(numbers);
    return all.filter((s) => s.count > 1).map((s) => `${s.settlement.name} ${s.count}`);
  };
  const german: [string, number, boolean?][] = [
    ['Berlin', 2, true], ['Hamburg', 3], ['München', 3], ['Frankfurt', 3], ['Dresden', 5], ['Köln', 6],
  ];
  expect(share(german)).toEqual(['Berlin 3', 'Hamburg 2', 'München 2', 'Frankfurt 2']);
  // Wenige Nummern: Gleichrangige gehen nur gemeinsam.
  expect(share(german, 18)).toEqual(['Berlin 2']);
  // Kein klarer Vorsprung, zu viele Gleichrangige, gar keine Großstadt.
  expect(share([['A', 4], ['B', 5], ['C', 8]])).toEqual(['A 2', 'B 2', 'C 2']);
  expect(share(['A', 'B', 'C', 'D', 'E'].map((name) => [name, 7]))).toEqual([]);
  expect(share([])).toEqual([]);
});

test('Ein Inselort an einer Fähre verdrängt keinen wichtigeren Ort', () => {
  const board = createBoard(20, 20);
  const spot = (name: string, col: number, row: number, value: number): Spot => ({
    settlement: { name, kind: 'town', rank: 5, detail: 0, capital: false, at: { x: 0, y: 0 } },
    field: row * 20 + col,
    value,
  });
  const island = spot('Insel', 10, 10, 30);
  const all = [
    spot('Hauptstadt', 8, 10, 160),
    spot('Direkt daneben', 11, 10, 90),
    island,
    spot('Unwichtiger', 12, 10, 20),
    spot('Fern', 2, 2, 10),
    spot('Auch fern', 17, 17, 10),
  ];
  const names = chooseTowns(board, all, 4, [island]).map((s) => s.settlement.name);
  expect(names).toEqual(['Insel', 'Hauptstadt', 'Fern', 'Auch fern']);
});

test('andere Plangrößen und leere Gegenden brechen nicht', () => {
  const empty: GeoData = {
    cols: 3,
    rows: 3,
    metersPerField: 1000,
    water: [],
    waterways: [],
    largeRivers: null,
    settlements: [],
    ferries: [],
    elevation: null,
    countries: [],
    borders: [],
  };
  const { plan, notes } = generatePlan(empty, DEFAULT_OPTIONS);
  expect(plan.places).toEqual([]);
  expect(notes[0]).toMatch(/Nur 0 statt 36 Nummern/);
  const ocean = { kind: 'ocean' as const, rings: [box(-500, -500, 2000, 2000)], clip: everywhere };
  const sea = generatePlan({ ...empty, cols: 40, rows: 30, water: [ocean] }, DEFAULT_OPTIONS);
  expect(new Set(sea.plan.terrain)).toEqual(new Set(['sea']));
  expect(sea.plan.ferries).toEqual([]);
});

test('Länder im Ausschnitt mit deutschen Namen, auch an der Datumsgrenze', () => {
  const atlas = JSON.parse(
    readFileSync(new URL('../../node_modules/world-atlas/countries-10m.json', import.meta.url), 'utf8'),
  ) as WorldAtlas;
  const names = (f: Partial<Frame>) => countriesIn(atlas, { ...frame, ...f }).map((c) => c.name);
  expect(names({})).toEqual(expect.arrayContaining(['Deutschland', 'Frankreich', 'Italien', 'Schweiz']));
  expect(names({})).not.toContain('Russland');
  expect(names({ lat: -17.7, lon: 179.5 })).toEqual(['Fidschi']);
});

test('Quellenangaben richten sich nach Gegend und genutzten Daten', () => {
  const alps = planSources(frame, { elevation: true, borders: true }).join('\n');
  expect(alps).toContain('OpenStreetMap');
  expect(alps).toContain('OpenMapTiles');
  expect(alps).toContain('Copernicus');
  expect(alps).toContain('offene Daten Österreichs');
  expect(alps).toContain('Natural Earth');
  expect(alps).not.toContain('Australia');
  expect(planSources(frame, { elevation: false, borders: false })).toHaveLength(1);
});
