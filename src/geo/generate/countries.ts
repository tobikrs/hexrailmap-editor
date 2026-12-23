/** In welchem Land ein Ort wirklich liegt, auch dicht an der Grenze. */
import type { Point } from '../../core/hex.ts';
import { cellAt, countryCells, MARGIN, rasterSize } from './raster.ts';
import type { GeoData, Settlement } from './types.ts';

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
  return settlements.filter(({ at }) => {
    const country = countryAt(at);
    return country === null || home.includes(country);
  });
}

/**
 * Bestimmt das Land eines Punkts (`Country.id`), `null` fernab aller Länder. Die groben
 * Länderflächen allein ordnen Städte wie Passau oder Konstanz dem Nachbarland zu. Deshalb zählt
 * die Umgebung diesseits der genauen Grenzlinien: Das Land, das dort überwiegt, ist es.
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
