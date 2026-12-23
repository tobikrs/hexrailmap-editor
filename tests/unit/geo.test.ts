/** Bausteine des Generators an kleinen, von Hand gebauten Daten. */
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { boardSize, fieldCenter, vertexFields, vertexPoint, type Point } from '../../src/core/hex.ts';
import type { Terrain } from '../../src/core/plan.ts';
import { countriesIn, type WorldAtlas } from '../../src/geo/borders.ts';
import { createBoard, fieldDistances, groupFields } from '../../src/geo/generate/board.ts';
import { buildCourses } from '../../src/geo/generate/courses.ts';
import { chooseHills, MAX_HILL_GROUP } from '../../src/geo/generate/hills.ts';
import { generatePlan } from '../../src/geo/generate/index.ts';
import { chooseTowns, shareNumbers, type Spot } from '../../src/geo/generate/places.ts';
import { buildRaster } from '../../src/geo/generate/raster.ts';
import { layRivers } from '../../src/geo/generate/rivers.ts';
import { DEFAULT_OPTIONS, type GeoData, type Waterway } from '../../src/geo/generate/types.ts';
import { shapeCoast } from '../../src/geo/generate/water.ts';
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

  test('eine schmale Landbrücke bleibt begehbar', () => {
    // Zwei Landhälften, verbunden durch einen 5 mm breiten Damm.
    const { terrain } = coastOf([box(60, -50, 84, 50), box(60, 55, 84, 300)]);
    expect(groupFields(board, (f) => terrain[f] === 'land').groups).toHaveLength(1);
  });
});

test('Hügelgruppen bleiben unter der Höchstgröße', () => {
  const board = createBoard(20, 15);
  // Ein einziger großer Berg in der Mitte.
  const middle = fieldCenter(10, 7);
  const scores = Float64Array.from(board.center, (c) => -Math.hypot(c.x - middle.x, c.y - middle.y));
  const hills = chooseHills(board, scores, () => true, 0.25);
  const sizes = groupFields(board, (f) => hills.has(f)).groups.map((g) => g.length);
  expect(hills.size).toBeGreaterThanOrEqual(75);
  expect(sizes.length).toBeGreaterThan(3);
  expect(Math.max(...sizes)).toBeLessThanOrEqual(MAX_HILL_GROUP + 1);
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
      density: 1,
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
