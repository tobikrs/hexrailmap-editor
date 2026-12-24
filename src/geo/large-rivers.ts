/**
 * Large rivers from a bundled list (Natural Earth, public domain). Coarse map tiles lack most rivers or their
 * names. The file is created with `node scripts/flussliste.ts`.
 */
import { boardSize, distance, HEX_MM, type Point } from '../core/hex.ts';
import { LAST_RANK, type LargeRiver, type LargeRivers } from './generate/types.ts';
import { nominalKm, projectionOf, toMm, type Frame } from './mercator.ts';

/**
 * Up to which rank rivers appear, by field width in km at 50° latitude. Below that the tiles are more
 * accurate.
 */
const RANKS: readonly (readonly [km: number, rank: number])[] = [
  [130, 5],
  [60, 6],
  [30, 7],
  [16, 8],
  [9, LAST_RANK],
];
/** Shorter rivers are dropped, in fields. */
const MIN_LENGTH = 4;
/** Margin in mm, so that rivers at the plan edge are complete. */
const MARGIN = 2 * HEX_MM;

export const rankFor = (km: number): number | null => RANKS.find(([from]) => km >= from)?.[1] ?? null;

/** A course of the list in world coordinates. */
export interface ListedRiver extends LargeRiver {
  /** Length of all connected courses of the same rank in world coordinates. */
  total: number;
}

/**
 * Courses as [rank, name, numbers]: world coordinates × 100,000, from the second point on the difference to
 * the previous one.
 */
type Line = readonly [rank: number, name: string, numbers: readonly number[]];

let entries: Promise<ListedRiver[]> | null = null;
/** Only loaded when needed: the list is around 600 KB. */
export function listedRivers(): Promise<ListedRiver[]> {
  entries ??= import('./large-rivers-list.ts').then(({ default: list }) => read(list as unknown as Line[]));
  entries.catch(() => (entries = null));
  return entries;
}

/** Shorter rivers are dropped, so that no stubs remain. */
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

/** Large rivers in the excerpt with their whole course; `null` where the map tiles are more accurate. */
export async function largeRiversIn(frame: Frame): Promise<LargeRivers | null> {
  const projection = projectionOf(frame);
  const rank = rankFor(nominalKm(projection.worldPerMm));
  if (rank === null) return null;
  const size = boardSize(frame.cols, frame.rows);
  const rivers = (await listedRivers()).flatMap((river): LargeRiver[] => {
    if (!isLongEnough(river, projection.worldPerMm)) return [];
    // Beyond the date line the world repeats.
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
