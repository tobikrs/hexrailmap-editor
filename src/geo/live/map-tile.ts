/** Eine Kartenkachel, einmal gelesen, in eigenen Koordinaten 0..`TILE_UNITS`. So passt sie auf jedes Gitter. */
import { distance, edgeBetween, type EdgeKey, type Point } from '../../core/hex.ts';
import { cornersAlong } from '../generate/corners.ts';
import type { WaterKind } from '../generate/types.ts';
import type { Rect } from '../mercator.ts';
import { decodeTiles, type TileId } from '../tiles.ts';
import type { Lattice } from './grid.ts';

export const TILE_UNITS = 1000;
/** Ein Kanal zählt für die Länge eines Flusses weniger, wie im Generator. */
const CANAL_WEIGHT = 0.45;

export interface WaterArea {
  kind: WaterKind;
  rings: Point[][];
  /** Nur dieser Bereich (die Kachel) gilt; daneben wiederholt sich der Rand der Nachbarkachel. */
  clip: Rect;
  box: Rect;
}

export interface MapTile {
  water: WaterArea[];
  /** Benannte Flüsse und Kanäle ohne Bäche. */
  rivers: { name: string; points: Point[] }[];
  /** Gewichtete Länge je Flussname in Weltkoordinaten. */
  lengths: Map<string, number>;
  borders: Point[][];
}

/** Eine gelesene Kachel an ihrem Platz. `x` darf über die Datumsgrenze hinausgehen. */
export interface PlacedTile {
  id: TileId;
  tile: MapTile;
}

export function readMapTile(id: TileId, bytes: Uint8Array): MapTile {
  const size = 2 ** -id.z;
  const { water, waterways, borders } = decodeTiles([{ ...id, bytes }], {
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
    borders,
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

/** Linien einer Kachel auf den Feldkanten eines Gitters. */
export interface SnappedLines {
  rivers: Map<string, EdgeKey[]>;
  borders: EdgeKey[];
}

export function snapLines({ id, tile }: PlacedTile, { origin, worldPerMm }: Lattice): SnappedLines {
  const size = 2 ** -id.z;
  const mm = (p: Point): Point => ({
    x: ((id.x + p.x / TILE_UNITS) * size - origin.x) / worldPerMm,
    y: ((id.y + p.y / TILE_UNITS) * size - origin.y) / worldPerMm,
  });
  const rivers = new Map<string, Set<EdgeKey>>();
  for (const { name, points } of tile.rivers) {
    const edges = rivers.get(name) ?? new Set();
    rivers.set(name, edges);
    for (const edge of edgesAlong(points.map(mm))) edges.add(edge);
  }
  const borders = new Set<EdgeKey>();
  for (const line of tile.borders) {
    // Hin und zurück hebt sich auf: Eine Grenze umschließt Flächen, sie hat keine losen Enden.
    for (const edge of edgesAlong(line.map(mm), true)) if (!borders.delete(edge)) borders.add(edge);
  }
  return { rivers: new Map([...rivers].map(([name, edges]) => [name, [...edges]])), borders: [...borders] };
}

function edgesAlong(points: readonly Point[], loops = false): EdgeKey[] {
  const path = cornersAlong(points, loops);
  return path.slice(1).map((v, i) => edgeBetween(path[i]!, v));
}
