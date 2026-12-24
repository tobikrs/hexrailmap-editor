/** Country per field: the same answer, no matter where plan or block begin. */
import { describe, expect, test, vi } from 'vitest';
import { allLands, countryId } from '../../scripts/vorschau-daten.ts';
import { fieldAt, fieldCenter, neighbors, type Field } from '../../src/core/hex.ts';
import { countriesIn } from '../../src/geo/borders.ts';
import { CountryMap } from '../../src/geo/live/countries.ts';
import { blockOf, cornerFor, fieldUnder, frameAt, indexInBlock, latticeAt, stepFor, type Lattice } from '../../src/geo/live/grid.ts';
import { massAt, nearestArea } from '../../src/geo/live/lands.ts';
import { lonLatToWorld, projectionOf, toMm, toWorld } from '../../src/geo/mercator.ts';

const lands = allLands();
const nameOf = (id: string) => lands.countries.find((c) => c.id === id)!.name;
/** Grid field at a place. */
const fieldOn = (lattice: Lattice, lat: number, lon: number): Field => fieldAt(toMm(lattice, lonLatToWorld(lon, lat)));

describe('country per field', () => {
  test('inland, the country under the field counts', () => {
    const lattice = latticeAt(stepFor(11));
    const map = new CountryMap(lattice, lands);
    for (const [name, lat, lon] of [['Schweiz', 46.8, 8.2], ['Österreich', 47.3, 11.4], ['Italien', 45.5, 9.2]] as const) {
      expect(map.measured(fieldOn(lattice, lat, lon))).toBe(countryId(name));
    }
  });

  test('split fields belong to the country with the largest share', () => {
    const lattice = latticeAt(stepFor(11));
    const map = new CountryMap(lattice, lands);
    // Lake Constance and Alpine Rhine: four countries in a small space.
    const corner = cornerFor(lattice, lonLatToWorld(9.4, 47.3), 16, 12);
    let split = 0;
    for (let i = 0; i < 16 * 12; i++) {
      const field = fieldUnder(corner, i % 16, Math.floor(i / 16));
      const center = fieldCenter(field.col, field.row);
      // Recounted independently, with other points.
      const counts = new Map<string, number>();
      let all = 0;
      for (let dy = -6.7; dy < 7; dy += 0.65) {
        for (let dx = -5.8; dx < 6; dx += 0.61) {
          const p = { x: center.x + dx, y: center.y + dy };
          const under = fieldAt(p);
          if (under.col !== field.col || under.row !== field.row) continue;
          const { x, y } = toWorld(lattice, p);
          const area = lands.areas.find((a) => x >= a.left && x <= a.right && y >= a.top && y <= a.bottom && massAt({ ...lands, areas: [a] }, x, y) >= 0);
          if (area) counts.set(lands.countries[area.country]!.id, (counts.get(lands.countries[area.country]!.id) ?? 0) + 1);
          all++;
        }
      }
      const [first, second] = [...counts].sort((a, b) => b[1] - a[1]);
      if (second) split++;
      // The position of the points decides nearly equal shares.
      if (first && first[1] - (second?.[1] ?? 0) > 0.05 * all) expect(map.measured(field)).toBe(first[0]);
    }
    expect(split).toBeGreaterThan(40);
  });

  test('plan and preview agree in every field, no matter where the plan begins', () => {
    // South Funen Archipelago: coast, islands and border, the plan starts in even and odd rows.
    const lattice = latticeAt(stepFor(6));
    const map = new CountryMap(lattice, lands);
    const start = cornerFor(lattice, lonLatToWorld(9.8, 54.8), 20, 15);
    const seen = new Set<number>();
    for (const [dc, dr] of [[0, 0], [1, 1], [3, 2], [7, 5], [-4, -9]] as const) {
      const corner = { col: start.col + dc, row: start.row + dr };
      const countries = countriesIn(lands, frameAt(lattice, corner, 20, 15));
      let fields = 0;
      for (const { id, fields: own } of countries) {
        for (const key of own) {
          const [col, row] = key.split(',').map(Number) as [number, number];
          const under = fieldUnder(corner, col, row);
          expect(map.at(under)).toBe(id);
          seen.add(indexInBlock(under));
          fields++;
        }
      }
      // Every field including the map rim has exactly one country.
      expect(fields).toBeGreaterThanOrEqual(20 * 15);
      expect(new Set(countries.flatMap((c) => c.fields)).size).toBe(fields);
    }
    expect(seen.size).toBe(64);
  });

  test('plan laid by hand: same country as on the grid at the same spot', () => {
    // Without a preview the plan lies anywhere; its first field then starts a grid of its own.
    const frame = { lat: 47.6, lon: 9.2, cols: 12, rows: 9, metersPerField: 4000 };
    const map = new CountryMap(projectionOf(frame), lands);
    for (const { id, fields } of countriesIn(lands, frame)) {
      for (const key of fields) {
        const [col, row] = key.split(',').map(Number) as [number, number];
        expect(map.at({ col, row })).toBe(id);
      }
    }
  });

  test('where the country areas know only sea, the nearest country in the world counts', () => {
    const lattice = latticeAt(stepFor(1.2));
    const map = new CountryMap(lattice, lands);
    // Heligoland and Christiansø are too small for the country areas, the nearest land lies far outside a
    // plan.
    for (const [lat, lon, name] of [[54.18, 7.89, 'Germany'], [55.32, 15.19, 'Denmark']] as const) {
      const field = fieldOn(lattice, lat, lon);
      expect(map.measured(field)).toBeNull();
      expect(nameOf(map.at(field))).toBe(name);
      // Another excerpt asks for another piece of the grid and gets the same.
      const fresh = new CountryMap(lattice, lands);
      for (const near of neighbors(field.col, field.row)) fresh.at(near);
      expect(fresh.at(field)).toBe(map.at(field));
    }
  });

  test('across the date line, the same on both sides', () => {
    const lattice = latticeAt(stepFor(38));
    const map = new CountryMap(lattice, lands);
    // Taveuni in Fiji lies exactly on the date line, Chukotka reaches beyond it.
    for (const [lat, lon, name] of [[-16.8, 180.01, 'Fiji'], [-16.8, -180.01, 'Fiji'], [67, 185, 'Russia'], [67, -175, 'Russia']] as const) {
      expect(nameOf(map.at(fieldOn(lattice, lat, lon)))).toBe(name);
    }
    // West of the line in the water, the nearest land is one that is listed east in the data.
    const { x, y } = lonLatToWorld(179.9, 66);
    const near = nearestArea(lands, x, y);
    expect(near).toBe(nearestArea(lands, x - 1, y));
  });

  test('measures every block only once', () => {
    const lattice = latticeAt(stepFor(38));
    const spy = vi.fn();
    const watched = { ...lands, get areas() { spy(); return lands.areas; } };
    const map = new CountryMap(lattice, watched);
    const field = fieldOn(lattice, 50, 10);
    const { x, y } = blockOf(field);
    for (let i = 0; i < 64; i++) map.measured({ col: x * 8 + (i % 8), row: y * 8 + Math.floor(i / 8) });
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
