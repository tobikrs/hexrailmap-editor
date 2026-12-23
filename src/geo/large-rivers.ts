/**
 * Große Flüsse aus einer mitgelieferten Liste (Natural Earth, gemeinfrei). In groben Kartenkacheln
 * fehlen die meisten Flüsse oder ihre Namen. Die Datei entsteht mit `node scripts/flussliste.ts`.
 */
import { boardSize, distance, HEX_MM, type Point } from '../core/hex.ts';
import { LAST_RANK, type LargeRiver, type LargeRivers } from './generate/types.ts';
import { nominalKm, projectionOf, toMm, type Frame } from './mercator.ts';

/** Bis zu welchem Rang Flüsse erscheinen, nach Feldbreite in km bei 50° Breite. Darunter sind die Kacheln genauer. */
const RANKS: readonly (readonly [km: number, rank: number])[] = [
  [130, 5],
  [60, 6],
  [30, 7],
  [16, 8],
  [9, LAST_RANK],
];
/** Kürzere Flüsse entfallen, in Feldern. */
const MIN_LENGTH = 4;
/** Rand in mm, damit Flüsse am Planrand vollständig sind. */
const MARGIN = 2 * HEX_MM;

export const rankFor = (km: number): number | null => RANKS.find(([from]) => km >= from)?.[1] ?? null;

/** Ein Lauf der Liste in Weltkoordinaten. */
export interface ListedRiver extends LargeRiver {
  /** Länge aller zusammenhängenden Läufe gleichen Rangs in Weltkoordinaten. */
  total: number;
}

/** Läufe als [Rang, Name, Zahlen]: Weltkoordinaten × 100.000, ab dem zweiten Punkt der Unterschied zum vorigen. */
type Line = readonly [rank: number, name: string, numbers: readonly number[]];

let entries: Promise<ListedRiver[]> | null = null;
/** Erst bei Bedarf geladen: Die Liste ist rund 600 KB groß. */
export function listedRivers(): Promise<ListedRiver[]> {
  entries ??= import('./large-rivers-list.ts').then(({ default: list }) => read(list as unknown as Line[]));
  entries.catch(() => (entries = null));
  return entries;
}

/** Kürzere Flüsse entfallen, damit keine Stummel übrig bleiben. */
export const isLongEnough = (river: ListedRiver, worldPerMm: number): boolean =>
  river.total >= MIN_LENGTH * HEX_MM * worldPerMm;

function read(list: readonly Line[]): ListedRiver[] {
  const parent = list.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i]!)));
  const ends = new Map<string, number>();
  const totals = new Map<number, number>();
  const rivers = list.map(([rank, name, numbers], i): LargeRiver => {
    const points: Point[] = [];
    let [x, y] = [0, 0];
    for (let k = 0; k < numbers.length; k += 2) {
      x += numbers[k]!;
      y += numbers[k + 1]!;
      points.push({ x: x / 1e5, y: y / 1e5 });
    }
    for (const p of [points[0]!, points.at(-1)!]) {
      const key = `${rank}|${Math.round(p.x * 1e5)}|${Math.round(p.y * 1e5)}`;
      const other = ends.get(key);
      if (other === undefined) ends.set(key, i);
      else parent[root(i)] = root(other);
    }
    return { rank, name, points };
  });
  rivers.forEach(({ points }, i) => {
    const length = points.reduce((sum, p, k) => (k ? sum + distance(p, points[k - 1]!) : 0), 0);
    totals.set(root(i), (totals.get(root(i)) ?? 0) + length);
  });
  return rivers.map((river, i) => ({ ...river, total: totals.get(root(i))! }));
}

/** Große Flüsse im Ausschnitt mit ganzem Verlauf; `null`, wo die Kartenkacheln genauer sind. */
export async function largeRiversIn(frame: Frame): Promise<LargeRivers | null> {
  const projection = projectionOf(frame);
  const rank = rankFor(nominalKm(projection.worldPerMm));
  if (rank === null) return null;
  const size = boardSize(frame.cols, frame.rows);
  const rivers = (await listedRivers()).flatMap((river): LargeRiver[] => {
    if (!isLongEnough(river, projection.worldPerMm)) return [];
    // Über die Datumsgrenze hinaus wiederholt sich die Welt.
    return [-1, 0, 1].flatMap((turn) => {
      const points = river.points.map((p) => toMm(projection, { x: p.x + turn, y: p.y }));
      const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
      const near =
        Math.max(...xs) >= -MARGIN && Math.min(...xs) <= size.width + MARGIN &&
        Math.max(...ys) >= -MARGIN && Math.min(...ys) <= size.height + MARGIN;
      return near ? [{ rank: river.rank, name: river.name, points }] : [];
    });
  });
  return { rank, rivers };
}
