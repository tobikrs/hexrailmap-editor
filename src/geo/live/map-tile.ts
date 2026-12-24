/** A map tile, read once, in its own coordinates 0..`TILE_UNITS`. That way it fits any grid. */
import { distance, edgeBetween, type EdgeKey, type Point } from '../../core/hex.ts';
import { cornersAlong } from '../generate/corners.ts';
import type { WaterKind } from '../generate/types.ts';
import type { Rect } from '../mercator.ts';
import { decodeTiles, type TileId } from '../tiles.ts';
import type { Lattice } from './grid.ts';

export const TILE_UNITS = 1000;
/** A canal counts for less towards the length of a river, as in the generator. */
const CANAL_WEIGHT = 0.45;

export interface WaterArea {
  kind: WaterKind;
  rings: Point[][];
  /** Only this area (the tile) applies; beside it the margin of the neighbouring tile repeats. */
  clip: Rect;
  box: Rect;
}

export interface MapTile {
  water: WaterArea[];
  /** Named rivers and canals without streams. */
  rivers: { name: string; points: Point[] }[];
  /** Weighted length per river name in world coordinates. */
  lengths: Map<string, number>;
}

/** A read tile in its place. `x` may go beyond the date line. */
export interface PlacedTile {
  id: TileId;
  tile: MapTile;
}

export function readMapTile(id: TileId, bytes: Uint8Array): MapTile {
  const size = 2 ** -id.z;
  const { water, waterways } = decodeTiles([{ ...id, bytes }], {
    origin: { x: id.x * size, y: id.y * size },
    worldPerMm: size / TILE_UNITS,
  });
  const named = waterways.filter((w) => w.name && w.kind !== 'stream');
  const lengths = new Map<string, number>();
  for (const { name, kind, points } of named) {
    const length = points.reduce((sum, p, i) => (i ? sum + distance(points[i - 1]!, p) : 0), 0);
    const weight = kind === 'river' ? 1 : CANAL_WEIGHT;
    lengths.set(name, (lengths.get(name) ?? 0) + (length * size * weight) / TILE_UNITS);
  }
  return {
    water: water.map((w) => ({ ...w, box: boxOf(w.rings) })),
    rivers: named.map(({ name, points }) => ({ name, points })),
    lengths,
  };
}

function boxOf(rings: readonly (readonly Point[])[]): Rect {
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const ring of rings) {
    for (const p of ring) {
      if (p.x < box.left) box.left = p.x;
      if (p.x > box.right) box.right = p.x;
      if (p.y < box.top) box.top = p.y;
      if (p.y > box.bottom) box.bottom = p.y;
    }
  }
  return box;
}

/** Rivers of a tile by name on the field edges of a grid. */
export function snapRivers({ id, tile }: PlacedTile, { origin, worldPerMm }: Lattice): Map<string, EdgeKey[]> {
  const size = 2 ** -id.z;
  const mm = (p: Point): Point => ({
    x: ((id.x + p.x / TILE_UNITS) * size - origin.x) / worldPerMm,
    y: ((id.y + p.y / TILE_UNITS) * size - origin.y) / worldPerMm,
  });
  const rivers = new Map<string, Set<EdgeKey>>();
  for (const { name, points } of tile.rivers) {
    const edges = rivers.get(name) ?? new Set();
    rivers.set(name, edges);
    const path = cornersAlong(points.map(mm));
    path.slice(1).forEach((v, i) => edges.add(edgeBetween(path[i]!, v)));
  }
  return new Map([...rivers].map(([name, edges]) => [name, [...edges]]));
}
