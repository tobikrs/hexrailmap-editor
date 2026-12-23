/** In welchem Land ein Ort wirklich liegt, auch dicht an der Grenze, und wo Nachbarländer anschließen. */
import { fieldCenter, inBoard, neighbors, type Point } from '../../core/hex.ts';
import type { Board } from './board.ts';
import { stature } from './places.ts';
import { cellAt, countryCells, MARGIN, rasterSize } from './raster.ts';
import type { Country, GeoData, Settlement } from './types.ts';

/**
 * Umkreis in Metern, in dem die Ländergrenzen verglichen werden. Die groben Flächen liegen bis zu
 * zwei Kilometer daneben, der Umkreis muss deutlich größer sein.
 */
const RADIUS = 8000;
/** Grenzen des Umkreises in mm: mehrere Rasterzellen, aber nicht über den Rand des Rasters. */
const [LEAST, MOST] = [2.4, MARGIN];
const RINGS = 5;
const DIRECTIONS = 24;

type Area = Pick<GeoData, 'cols' | 'rows' | 'metersPerField' | 'countries' | 'borders'>;

/** Orte, die in den Heimatländern liegen. Entscheidend ist die wirkliche Lage, nicht das Feld. */
export function domesticSettlements(
  area: Area,
  settlements: readonly Settlement[],
  home: readonly string[] | null,
): readonly Settlement[] {
  if (home === null) return settlements;
  const countryAt = countryLookup(area);
  const raster = rasterSize(area.cols, area.rows);
  return settlements.filter(({ at }) => {
    const country = countryAt(at);
    return country === null ? cellAt(raster, at) >= 0 : home.includes(country);
  });
}

/** Die wichtigste bekannte Stadt je Land (`Country.id`), auch weit außerhalb des Plans. */
export function mainCities(
  area: Area,
  settlements: readonly Settlement[],
  countries: Iterable<string>,
): Map<string, Settlement> {
  const countryAt = countryLookup(area);
  const missing = new Set(countries);
  const cities = new Map<string, Settlement>();
  const ranked = settlements
    .filter((s) => s.kind === 'city' || s.kind === 'town')
    .sort((a, b) => stature(b) - stature(a) || a.detail - b.detail || a.name.localeCompare(b.name));
  for (const city of ranked) {
    if (missing.size === 0) break;
    const country = countryAt(city.at);
    if (country !== null && missing.delete(country)) cities.set(country, city);
  }
  return cities;
}

/**
 * Felder der Heimat an der Grenze, je Nachbarland (`Country.id`). `isAbroad` nennt das Ausland auf
 * dem Plan. Am Planrand zählt auch ein Land, das knapp dahinter über Land anschließt, sonst fehlte
 * etwa Dänemark auf einer Deutschlandkarte.
 */
export function borderFields(
  board: Board,
  countries: readonly Country[],
  home: readonly string[],
  allowed: (field: number) => boolean,
  isAbroad: (field: number) => boolean,
  countryOf: readonly (string | null)[],
): Map<string, number[]> {
  const raster = rasterSize(board.cols, board.rows);
  const cells = countryCells(raster, countries);
  /** Erstes fremdes Land auf der Geraden durch das gedachte Nachbarfeld, bis Wasser oder Rasterende. */
  const beyond = (from: Point, to: Point): string | null => {
    for (let t = 0.5; ; t += 0.1) {
      const p = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
      const id = countries[cells[cellAt(raster, p)] ?? -1]?.id;
      if (!id || !home.includes(id)) return id ?? null;
    }
  };
  const borders = new Map<string, number[]>();
  for (let field = 0; field < board.size; field++) {
    if (!allowed(field)) continue;
    const beside = neighbors(field % board.cols, Math.floor(field / board.cols)).map(({ col, row }) => {
      if (!inBoard(board.cols, board.rows, col, row)) {
        return beyond(board.center[field]!, fieldCenter(col, row));
      }
      const other = row * board.cols + col;
      return isAbroad(other) ? countryOf[other] : null;
    });
    for (const id of new Set(beside)) {
      if (!id || home.includes(id)) continue;
      borders.set(id, [...(borders.get(id) ?? []), field]);
    }
  }
  return borders;
}

/** Liegt der Punkt in der Fläche (Außenring und Löcher)? */
const contains = (rings: readonly (readonly Point[])[], p: Point): boolean =>
  rings.reduce((odd, ring) => {
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length]!;
      if (a.y > p.y !== b.y > p.y && p.x < a.x + ((p.y - a.y) / (b.y - a.y)) * (b.x - a.x)) odd = !odd;
    });
    return odd;
  }, false);

/**
 * Bestimmt das Land eines Punkts (`Country.id`), `null` fernab aller Länder. Die groben
 * Länderflächen allein ordnen Städte wie Passau oder Konstanz dem Nachbarland zu. Deshalb zählt
 * die Umgebung diesseits der genauen Grenzlinien: Das Land, das dort überwiegt, ist es.
 * Außerhalb des Rasters gibt es keine genauen Grenzen, dort genügen die groben Flächen.
 */
export function countryLookup(area: Area): (p: Point) => string | null {
  const { cols, rows, metersPerField, countries, borders } = area;
  const raster = rasterSize(cols, rows);
  const cells = countryCells(raster, countries);
  const radius = Math.max(LEAST, Math.min(MOST, (RADIUS / metersPerField) * 12));
  const segments = borders.flatMap((line) =>
    line.slice(1).map((b, i): [Point, Point] => [line[i]!, b]),
  );
  return (p) => {
    if (cellAt(raster, p) < 0) {
      return countries.find((c) => c.polygons.some((rings) => contains(rings, p)))?.id ?? null;
    }
    const near = segments.filter(
      ([a, b]) =>
        Math.min(a.x, b.x) <= p.x + radius &&
        Math.max(a.x, b.x) >= p.x - radius &&
        Math.min(a.y, b.y) <= p.y + radius &&
        Math.max(a.y, b.y) >= p.y - radius,
    );
    const votes = new Map<number, number>();
    for (let d = 0; d < DIRECTIONS; d++) {
      const angle = (2 * Math.PI * d) / DIRECTIONS;
      for (let ring = 1; ring <= RINGS; ring++) {
        const r = (radius * ring) / RINGS;
        const q = { x: p.x + r * Math.cos(angle), y: p.y + r * Math.sin(angle) };
        if (near.some(([a, b]) => crosses(p, q, a, b))) break;
        const country = cells[cellAt(raster, q)] ?? -1;
        // Weiter außen fällt die Ungenauigkeit der Flächen weniger ins Gewicht.
        if (country >= 0) votes.set(country, (votes.get(country) ?? 0) + ring);
      }
    }
    let best = -1;
    let most = 0;
    for (const [country, count] of votes) if (count > most) [best, most] = [country, count];
    return countries[best]?.id ?? null;
  };
}

const side = (a: Point, b: Point, p: Point) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);

const crosses = (p: Point, q: Point, a: Point, b: Point): boolean =>
  side(p, q, a) > 0 !== side(p, q, b) > 0 && side(a, b, p) > 0 !== side(a, b, q) > 0;
