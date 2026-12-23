/**
 * Baut `src/geo/large-rivers.json` aus Natural Earth (gemeinfrei, https://www.naturalearthdata.com).
 * Aufruf: node scripts/flussliste.ts <Ordner mit ne_10m_rivers_lake_centerlines.geojson und ne_10m_rivers_europe.geojson>
 *
 * Je Lauf: [Rang, Name, Zahlen]. Die Zahlen sind Weltkoordinaten × 100.000, ab dem zweiten Punkt
 * als Unterschied zum vorigen. Rang 0 = größter Strom, 10 = kleiner Fluss.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { lonLatToWorld } from '../src/geo/mercator.ts';
import type { Point } from '../src/core/hex.ts';

const [dir = '.'] = process.argv.slice(2);
/** Erlaubte Abweichung beim Vereinfachen in Hunderttausendstel der Weltbreite; bei 50° Breite rund 260 m je Einheit. */
const TOLERANCE = 4;
const MAX_RANK = 10;

interface Feature {
  properties: { scalerank: number; name: string | null; featurecla: string };
  geometry: { type: string; coordinates: [number, number][] | [number, number][][] } | null;
}

/** Douglas-Peucker. */
function simplify(points: readonly Point[]): Point[] {
  if (points.length < 3) return [...points];
  const [a, b] = [points[0]!, points.at(-1)!];
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const square = dx * dx + dy * dy;
  let [most, at] = [0, 0];
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i]!;
    const t = square ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / square)) : 0;
    const d = Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y);
    if (d > most) [most, at] = [d, i];
  }
  if (most <= TOLERANCE) return [a, b];
  return [...simplify(points.slice(0, at + 1)).slice(0, -1), ...simplify(points.slice(at))];
}

const lines: [number, string, number[]][] = [];
for (const file of ['ne_10m_rivers_lake_centerlines', 'ne_10m_rivers_europe']) {
  const { features } = JSON.parse(readFileSync(`${dir}/${file}.geojson`, 'utf8')) as { features: Feature[] };
  for (const { properties, geometry } of features) {
    // Zeitweilige Flüsse sind meist trockene Wüstentäler.
    if (!geometry || properties.scalerank > MAX_RANK || properties.featurecla.startsWith('Intermittent')) continue;
    const parts = (geometry.type === 'MultiLineString' ? geometry.coordinates : [geometry.coordinates]) as [number, number][][];
    for (const part of parts) {
      const world = part.map(([lon, lat]) => {
        const p = lonLatToWorld(lon, lat);
        return { x: Math.round(p.x * 1e5), y: Math.round(p.y * 1e5) };
      });
      const points = simplify(world);
      if (points.length < 2) continue;
      const numbers = points.flatMap((p, i) => (i ? [p.x - points[i - 1]!.x, p.y - points[i - 1]!.y] : [p.x, p.y]));
      lines.push([properties.scalerank, properties.name ?? '', numbers]);
    }
  }
}
lines.sort((a, b) => a[0] - b[0]);
const out = new URL('../src/geo/large-rivers.json', import.meta.url);
writeFileSync(out, `[\n${lines.map((l) => JSON.stringify(l)).join(',\n')}\n]\n`);
console.log(lines.length, 'Läufe,', lines.reduce((s, l) => s + l[2].length / 2, 0), 'Punkte');
