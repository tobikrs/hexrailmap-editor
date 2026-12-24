/** Converts vector tiles (OpenMapTiles schema) into plan millimetres. Without network or browser. */
import { VectorTile, type VectorTileLayer } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import type { Point } from '../core/hex.ts';
import type { GeoData, Settlement, SettlementKind, WaterKind, Waterway } from './generate/types.ts';
import { toMm, type Projection, type Rect } from './mercator.ts';
import { placeName } from './names.ts';

export interface TileId {
  z: number;
  x: number;
  y: number;
}
export interface TileBytes extends TileId {
  bytes: Uint8Array;
}

const WATER_KINDS: Record<string, WaterKind> = {
  ocean: 'ocean',
  lake: 'lake',
  pond: 'lake',
  river: 'river',
  dock: 'river',
};
const SETTLEMENT_KINDS = new Set<string>([
  'city',
  'town',
  'village',
  'hamlet',
  'suburb',
  'quarter',
  'neighbourhood',
  'island',
] satisfies SettlementKind[]);

type Decoded = Pick<GeoData, 'water' | 'waterways' | 'settlements' | 'ferries' | 'borders'>;

/** Conversion from tile coordinates of a layer into plan millimetres. */
function mapper(projection: Projection, tile: TileId, extent: number) {
  const n = 2 ** tile.z;
  return (p: Point): Point =>
    toMm(projection, { x: (tile.x + p.x / extent) / n, y: (tile.y + p.y / extent) / n });
}

function* features(layer: VectorTileLayer | undefined) {
  for (let i = 0; layer && i < layer.length; i++) yield layer.feature(i);
}

/** Waters, river courses, places, ferry lines and national borders from the tiles of the main zoom level. */
export function decodeTiles(tiles: readonly TileBytes[], projection: Projection): Decoded {
  const result: Decoded = { water: [], waterways: [], settlements: [], ferries: [], borders: [] };
  for (const tile of tiles) {
    if (tile.bytes.length === 0) continue;
    const { layers } = new VectorTile(new PbfReader(tile.bytes));
    const { water, waterway, transportation, boundary } = layers;

    if (water) {
      const at = mapper(projection, tile, water.extent);
      const clip = tileRect(at, water.extent);
      for (const f of features(water)) {
        const kind = WATER_KINDS[String(f.properties['class'])];
        if (!kind || f.properties['intermittent'] || f.properties['brunnel'] === 'tunnel') continue;
        result.water.push({ kind, clip, rings: f.loadGeometry().map((ring) => ring.map(at)) });
      }
    }
    if (waterway) {
      const at = mapper(projection, tile, waterway.extent);
      const clip = tileRect(at, waterway.extent);
      for (const f of features(waterway)) {
        const kind = String(f.properties['class']);
        if (f.properties['brunnel'] === 'tunnel') continue;
        if (kind !== 'river' && kind !== 'canal' && kind !== 'stream') continue;
        const line: Omit<Waterway, 'points'> = {
          name: placeName(f.properties) ?? '',
          kind,
          intermittent: Boolean(f.properties['intermittent']),
        };
        for (const part of f.loadGeometry()) {
          for (const points of clipLine(part.map(at), clip)) result.waterways.push({ ...line, points });
        }
      }
    }
    if (transportation) {
      const at = mapper(projection, tile, transportation.extent);
      const clip = tileRect(at, transportation.extent);
      for (const f of features(transportation)) {
        if (f.properties['class'] !== 'ferry') continue;
        for (const part of f.loadGeometry()) result.ferries.push(...clipLine(part.map(at), clip));
      }
    }
    if (boundary) {
      const at = mapper(projection, tile, boundary.extent);
      const clip = tileRect(at, boundary.extent);
      for (const f of features(boundary)) {
        if (f.properties['admin_level'] !== 2) continue;
        for (const part of f.loadGeometry()) result.borders.push(...clipLine(part.map(at), clip));
      }
    }
  }
  result.settlements = decodeSettlements(tiles, projection);
  return result;
}

/** Only the places; for finer or coarser zoom levels. */
export function decodeSettlements(
  tiles: readonly TileBytes[],
  projection: Projection,
  /** Zoom level relative to the main zoom level, see `Settlement.detail`. */
  level = 0,
): Settlement[] {
  const found = new Map<string, Settlement>();
  for (const tile of tiles) {
    if (tile.bytes.length === 0) continue;
    const layer = new VectorTile(new PbfReader(tile.bytes)).layers['place'];
    if (!layer) continue;
    const at = mapper(projection, tile, layer.extent);
    let order = 0;
    for (const f of features(layer)) {
      order++;
      const kind = String(f.properties['class']);
      const name = placeName(f.properties);
      const point = f.loadGeometry()[0]?.[0];
      if (!name || !point || !SETTLEMENT_KINDS.has(kind)) continue;
      const settlement: Settlement = {
        name,
        kind: kind as SettlementKind,
        rank: Number(f.properties['rank'] ?? 30),
        detail: level + order / layer.length,
        capital: f.properties['capital'] === 2,
        at: at(point),
      };
      mergeSettlement(found, settlement);
    }
  }
  return [...found.values()];
}

/** The same place appears at the edge of several tiles and in several zoom levels. */
export function mergeSettlements(...lists: readonly (readonly Settlement[])[]): Settlement[] {
  const found = new Map<string, Settlement>();
  for (const list of lists) for (const s of list) mergeSettlement(found, s);
  return [...found.values()];
}

function mergeSettlement(found: Map<string, Settlement>, s: Settlement): void {
  // The same name within a radius of about one field counts as the same place.
  const [cx, cy] = [Math.round(s.at.x / 12), Math.round(s.at.y / 12)];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      const key = `${s.kind}|${s.name}|${cx + dx}|${cy + dy}`;
      const old = found.get(key);
      if (!old) continue;
      old.rank = Math.min(old.rank, s.rank);
      old.detail = Math.min(old.detail, s.detail);
      return;
    }
  }
  found.set(`${s.kind}|${s.name}|${cx}|${cy}`, { ...s });
}

function tileRect(at: (p: Point) => Point, extent: number): Rect {
  const a = at({ x: 0, y: 0 });
  const b = at({ x: extent, y: extent });
  return { left: a.x, top: a.y, right: b.x, bottom: b.y };
}

/** Clips a line to a rectangle (Liang–Barsky per section). */
export function clipLine(points: readonly Point[], rect: Rect): Point[][] {
  const parts: Point[][] = [];
  let current: Point[] = [];
  const finish = () => {
    if (current.length > 1) parts.push(current);
    current = [];
  };
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    let [t0, t1] = [0, 1];
    for (const [p, q] of [
      [-dx, a.x - rect.left],
      [dx, rect.right - a.x],
      [-dy, a.y - rect.top],
      [dy, rect.bottom - a.y],
    ] as const) {
      if (p === 0) {
        if (q < 0) t0 = 2;
      } else if (p < 0) t0 = Math.max(t0, q / p);
      else t1 = Math.min(t1, q / p);
    }
    if (t0 >= t1) {
      finish();
      continue;
    }
    if (current.length === 0) current.push({ x: a.x + t0 * dx, y: a.y + t0 * dy });
    current.push({ x: a.x + t1 * dx, y: a.y + t1 * dy });
    if (t1 < 1) finish();
  }
  finish();
  return parts;
}
