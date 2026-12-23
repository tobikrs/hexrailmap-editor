/**
 * Misst die Küstenregel in Europa: getrennte Teile je Landmasse, verschmolzene Landmassen, fehlende
 * Länder, Abweichung der Landfläche je Land und bekannte Wege über Land. Je Maßstab eine Testdatei,
 * damit sie nebeneinander laufen.
 */
import { expect, test } from 'vitest';
import { allLands } from '../../scripts/vorschau-daten.ts';
import { fieldAt, fieldCenter, fieldKey, HEX_MM, neighbors, type Field } from '../../src/core/hex.ts';
import { COUNTRY, CoastMap } from '../../src/geo/live/coast.ts';
import { latticeAt, stepFor, type Lattice } from '../../src/geo/live/grid.ts';
import { massAt } from '../../src/geo/live/lands.ts';
import { lonLatToWorld, nominalKm, toMm, toWorld, worldToLonLat } from '../../src/geo/mercator.ts';

interface Region {
  west: number;
  east: number;
  south: number;
  north: number;
}
type LonLat = readonly [lon: number, lat: number];

const EUROPE: Region = { west: -25, east: 45, south: 34, north: 71.5 };
/** Kleinere Länder springen schon mit einem Feld um mehr als 15 %. */
const LEAST = 5;

/** Wege über Land, die es geben muss oder nicht geben darf: Name, verbunden, Start, Ziel, Umkreis in Grad. */
const WAYS: readonly (readonly [name: string, joined: boolean, from: LonLat, to: LonLat, around: Region])[] = [
  ['Jütland–Deutschland', true, [9.0, 55.3], [9.9, 52.5], { west: 6, east: 11.6, south: 51.5, north: 58 }],
  ['Kalabrien–Mittelitalien', true, [16.4, 39.3], [13.5, 41.9], { west: 11, east: 19, south: 37.5, north: 43 }],
  ['Peloponnes–Festland', true, [22.2, 37.3], [22.0, 39.5], { west: 20, east: 24.5, south: 36, north: 40.5 }],
  ['Ärmelkanal', false, [-1.0, 52.0], [2.6, 49.5], { west: -6, east: 8, south: 48, north: 56 }],
  ['Öresund', false, [12.1, 55.5], [14.0, 56.0], { west: 6, east: 16, south: 53.5, north: 59 }],
  ['Messina', false, [14.3, 37.5], [16.35, 39.0], { west: 11, east: 19, south: 36, north: 42 }],
  ['Gibraltar', false, [-5.0, 37.3], [-5.0, 34.0], { west: -10, east: 4, south: 32, north: 41 }],
  // Der Bosporus trennt nur, solange er die Türkei nicht zerschneidet; hier bleibt sie ganz.
  ['Bosporus', true, [28.0, 41.2], [30.5, 40.7], { west: 25, east: 33, south: 38, north: 43 }],
];

const newMap = (lattice: Lattice) => new CoastMap(lattice, allLands(), nominalKm(lattice.worldPerMm));
const fieldAtPlace = (lattice: Lattice, [lon, lat]: LonLat) => fieldAt(toMm(lattice, lonLatToWorld(lon, lat)));

function measureCoast(lattice: Lattice, map: CoastMap, region: Region) {
  const all = allLands();
  const a = fieldAtPlace(lattice, [region.west, region.north]);
  const b = fieldAtPlace(lattice, [region.east, region.south]);
  const inside = (f: Field) => f.col >= a.col && f.col <= b.col && f.row >= a.row && f.row <= b.row;
  const fields: Field[] = [];
  for (let row = a.row; row <= b.row; row++) for (let col = a.col; col <= b.col; col++) fields.push({ col, row });

  const land = new Map<string, Field>();
  const real = new Map<number, number>();
  const plan = new Map<number, number>();
  /** Größter Anteil je Land in einem Feld; vorhanden ist es, wenn ein Feld mit mindestens dem halben Land ist. */
  const most = new Map<number, number>();
  const present = new Set<number>();
  for (const { col, row } of fields) {
    for (const [country, share] of map.measure(col, row).countries) most.set(country, Math.max(most.get(country) ?? 0, share));
  }
  for (const { col, row } of fields) {
    const m = map.measure(col, row);
    const isLand = map.isLand(col, row);
    if (isLand) land.set(fieldKey(col, row), { col, row });
    for (const [country, share] of m.countries) {
      real.set(country, (real.get(country) ?? 0) + share);
      if (!isLand) continue;
      plan.set(country, (plan.get(country) ?? 0) + share / m.share);
      if (share >= 0.5 * most.get(country)!) present.add(country);
    }
  }
  const at = ({ col, row }: Field) => {
    const { lat, lon } = worldToLonLat(toWorld(lattice, fieldCenter(col, row)));
    return `${lat.toFixed(1)}/${lon.toFixed(1)}`;
  };

  // Teile je Landmasse: Felder verbunden, wenn sie nicht an einer Meerenge aneinanderstoßen.
  const seen = new Set<string>();
  const parts = new Map<number, { size: number; at: string; edge: boolean }[]>();
  const merged: string[] = [];
  for (const [key, f] of land) {
    const mass = map.pieceOf(f.col, f.row)?.mass ?? -1;
    for (const n of neighbors(f.col, f.row).slice(1, 4)) {
      if (land.has(fieldKey(n.col, n.row)) && map.isStrait(f, n)) merged.push(`${at(f)} – ${at(n)}`);
    }
    if (seen.has(key)) continue;
    seen.add(key);
    const group = [f];
    let edge = false;
    for (const g of group) {
      for (const n of neighbors(g.col, g.row)) {
        if (!inside(n)) edge = true;
        const k = fieldKey(n.col, n.row);
        if (seen.has(k) || !land.has(k) || map.pieceOf(n.col, n.row)?.mass !== mass) continue;
        seen.add(k);
        group.push(n);
      }
    }
    parts.set(mass, [...(parts.get(mass) ?? []), { size: group.length, at: at(f), edge }]);
  }
  const nameOf = (mass: number) => {
    const largest = all.masses[mass]?.areas.reduce((p, q) => (all.areas[q]!.size > all.areas[p]!.size ? q : p));
    return largest === undefined ? '?' : all.countries[all.areas[largest]!.country]!.name;
  };
  // Teile, die den Rand der Gegend berühren, können dahinter zusammenhängen.
  const broken = [...parts].flatMap(([mass, list]) => {
    const inner = list.filter((p) => !p.edge);
    const count = inner.length + (inner.length < list.length ? 1 : 0);
    return count > 1 ? [`${nameOf(mass)} (${inner.map((p) => `${p.at}: ${p.size}`).join(', ')})`] : [];
  });
  const size = (HEX_MM * lattice.worldPerMm) ** 2 * (Math.sqrt(3) / 2);
  const whole = [...real].filter(([c, n]) => n > 0.97 * (all.countries[c]!.size / size));
  return {
    broken,
    merged,
    missing: whole.filter(([c, n]) => n >= COUNTRY && !present.has(c)).map(([c]) => all.countries[c]!.name),
    area: whole
      .filter(([, n]) => n >= LEAST)
      .map(([c, n]) => ({ name: all.countries[c]!.name, fields: n, off: (plan.get(c) ?? 0) / n - 1 })),
  };
}

/** Ob ein Weg über Land führt; `null`, wenn eine Seite kein Feld hat. */
function onFoot(lattice: Lattice, map: CoastMap, from: LonLat, to: LonLat, around: Region): boolean | null {
  const a = fieldAtPlace(lattice, [around.west, around.north]);
  const b = fieldAtPlace(lattice, [around.east, around.south]);
  const inside = ({ col, row }: Field) => col >= a.col - 1 && col <= b.col + 1 && row >= a.row - 1 && row <= b.row + 1;
  /** Feld am Ort oder das nächste daneben, das für dieselbe Landmasse steht. */
  const landAt = (p: LonLat) => {
    const w = lonLatToWorld(...p);
    const [own, mass] = [fieldAtPlace(lattice, p), massAt(allLands(), w.x, w.y)];
    return [own, ...neighbors(own.col, own.row)].find((f) => map.isLand(f.col, f.row) && map.pieceOf(f.col, f.row)?.mass === mass);
  };
  const [start, end] = [landAt(from), landAt(to)];
  if (!start || !end) return null;
  const seen = new Set([fieldKey(start.col, start.row)]);
  const queue = [start];
  for (const f of queue) {
    if (f.col === end.col && f.row === end.row) return true;
    for (const n of neighbors(f.col, f.row)) {
      const key = fieldKey(n.col, n.row);
      if (seen.has(key) || !inside(n) || !map.isLand(n.col, n.row)) continue;
      seen.add(key);
      queue.push(n);
    }
  }
  return false;
}

/** Alle Prüfungen für einen Maßstab. `merged`: So viele Stellen mit verschmolzener Küste sind abgenommen. */
export function testCoast(km: number, merged: number): void {
  const lattice = latticeAt(stepFor(km));
  const map = newMap(lattice);

  test('Europa: nichts zerteilt, kein Land fehlt, Flächen stimmen', () => {
    const found = measureCoast(lattice, map, EUROPE);
    expect(found.broken).toEqual([]);
    expect(found.missing).toEqual([]);
    expect(found.merged.length).toBeLessThanOrEqual(merged);
    expect(found.area.length).toBeGreaterThan(3);
    // Ein Feld mehr oder weniger ist bei kleinen Ländern nicht zu vermeiden.
    const wrong = found.area.filter((a) => Math.round(100 * Math.abs(a.off)) > 15 && Math.abs(a.off) * a.fields > 1.5);
    expect(wrong).toEqual([]);
  });

  test.each(WAYS)('%s', (_, joined, from, to, around) => {
    const found = onFoot(lattice, map, from, to, around);
    if (joined) expect(found).toBe(true);
    else expect(found).not.toBe(true);
  });

  test('ein Ausschnitt, von einer anderen Ecke her gerechnet, ist gleich', () => {
    const other = newMap(lattice);
    const start = fieldAtPlace(lattice, [4, 58]);
    const different: string[] = [];
    for (let row = start.row + 23; row >= start.row; row--) {
      for (let col = start.col + 31; col >= start.col; col--) {
        if (other.isLand(col, row) !== map.isLand(col, row)) different.push(fieldKey(col, row));
      }
    }
    expect(different).toEqual([]);
  });
}
