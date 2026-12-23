/** Wasser und Höhen je Feld eines Blocks, gemessen an den Kartenkacheln. */
import { fieldAt, HEX_MM, HEX_RADIUS, type Point } from '../../core/hex.ts';
import { reliefOf, type FieldRelief } from '../generate/hills.ts';
import { CELL, fillRings, LAKE, LAND, MARGIN, OCEAN, RIVER } from '../generate/raster.ts';
import { ELEVATION_TILE } from '../elevation.ts';
import { toWorld } from '../mercator.ts';
import { BLOCK, BLOCK_FIELDS, BLOCK_HEIGHT, BLOCK_WIDTH, type BlockId, type Lattice } from './grid.ts';
import { TILE_UNITS, type PlacedTile } from './map-tile.ts';

/** Nummer des Felds unter einem Punkt des Blocks 0,0; -1 außerhalb. */
export const inBlock = (p: Point): number => {
  const { col, row } = fieldAt(p);
  return col >= 0 && row >= 0 && col < BLOCK && row < BLOCK ? row * BLOCK + col : -1;
};

/** Raster im halben Maßstab: rund 87 Zellen je Feld statt 350, das reicht für „mehr als die Hälfte“. */
const SCALE = 2;
const SIZE = { x: (BLOCK_WIDTH + HEX_MM) / SCALE, y: (BLOCK_HEIGHT + HEX_MM) / SCALE };
const GRID = { width: Math.ceil((SIZE.x + 2 * MARGIN) / CELL), height: Math.ceil((SIZE.y + 2 * MARGIN) / CELL) };
/** Rasterzellen, die in einem Feld des Blocks liegen. */
const CELLS: { cell: number; field: number }[] = [];
for (let cell = 0; cell < GRID.width * GRID.height; cell++) {
  const field = inBlock({
    x: (((cell % GRID.width) + 0.5) * CELL - MARGIN) * SCALE,
    y: ((Math.floor(cell / GRID.width) + 0.5) * CELL - MARGIN) * SCALE,
  });
  if (field >= 0) CELLS.push({ cell, field });
}

/** Anteile je Feld eines Blocks, 0..1. */
export interface WaterShares {
  [LAND]: Float64Array;
  [OCEAN]: Float64Array;
  [LAKE]: Float64Array;
  [RIVER]: Float64Array;
}

export function waterShares(lattice: Lattice, block: BlockId, tiles: readonly PlacedTile[]): WaterShares {
  const cells = new Uint8Array(GRID.width * GRID.height);
  const corner = toWorld(lattice, { x: block.x * BLOCK_WIDTH, y: block.y * BLOCK_HEIGHT });
  // Meer vor See vor Fluss: Wo sich Flächen überlagern, gewinnt die erste Art.
  for (const [kind, code] of [['river', RIVER], ['lake', LAKE], ['ocean', OCEAN]] as const) {
    for (const { id, tile } of tiles) {
      const size = 2 ** -id.z;
      const k = size / TILE_UNITS / lattice.worldPerMm / SCALE;
      const x0 = (id.x * size - corner.x) / lattice.worldPerMm / SCALE;
      const y0 = (id.y * size - corner.y) / lattice.worldPerMm / SCALE;
      for (const { kind: own, box, clip, rings } of tile.water) {
        if (own !== kind) continue;
        if (x0 + box.left * k > SIZE.x || x0 + box.right * k < 0 || y0 + box.top * k > SIZE.y || y0 + box.bottom * k < 0) continue;
        const [left, right, top, bottom] = [x0 + clip.left * k, x0 + clip.right * k, y0 + clip.top * k, y0 + clip.bottom * k];
        const placed = rings.map((ring) => ring.map((p) => ({ x: x0 + p.x * k, y: y0 + p.y * k })));
        fillRings(GRID, placed, (cell, x, y) => {
          if (x >= left && x < right && y >= top && y < bottom) cells[cell] = code;
        });
      }
    }
  }
  const shares: WaterShares = {
    [LAND]: new Float64Array(BLOCK_FIELDS),
    [OCEAN]: new Float64Array(BLOCK_FIELDS),
    [LAKE]: new Float64Array(BLOCK_FIELDS),
    [RIVER]: new Float64Array(BLOCK_FIELDS),
  };
  const total = new Uint32Array(BLOCK_FIELDS);
  for (const { cell, field } of CELLS) {
    total[field]!++;
    shares[cells[cell] as keyof WaterShares][field]!++;
  }
  for (const list of [shares[LAND], shares[OCEAN], shares[LAKE], shares[RIVER]]) {
    for (let f = 0; f < BLOCK_FIELDS; f++) list[f]! /= total[f]!;
  }
  return shares;
}

/** Messpunkte für Höhen, 1,2 mm auseinander: rund 87 je Feld. */
const STEP = 1.2;
const SAMPLES: (Point & { field: number })[] = [];
for (let y = STEP / 2; y < BLOCK_HEIGHT + HEX_RADIUS / 2; y += STEP) {
  for (let x = STEP / 2; x < BLOCK_WIDTH + HEX_MM / 2; x += STEP) {
    const field = inBlock({ x, y });
    if (field >= 0) SAMPLES.push({ x, y, field });
  }
}

/** Höhen je Feld eines Blocks. `tileAt` liefert die Meter einer Höhenkachel oder `null`, wenn es sie nicht gibt. */
export function blockRelief(
  { origin, worldPerMm }: Lattice,
  block: BlockId,
  zoom: number,
  tileAt: (x: number, y: number) => Float32Array | null,
): FieldRelief[] {
  const lists: number[][] = Array.from({ length: BLOCK_FIELDS }, () => []);
  const pixels = 2 ** zoom * ELEVATION_TILE;
  let [lastX, lastY, data]: [number, number, Float32Array | null] = [NaN, NaN, null];
  for (const { x, y, field } of SAMPLES) {
    const px = Math.floor((origin.x + (block.x * BLOCK_WIDTH + x) * worldPerMm) * pixels);
    const py = Math.floor((origin.y + (block.y * BLOCK_HEIGHT + y) * worldPerMm) * pixels);
    const [tx, ty] = [Math.floor(px / ELEVATION_TILE), Math.floor(py / ELEVATION_TILE)];
    if (tx !== lastX || ty !== lastY) [lastX, lastY, data] = [tx, ty, tileAt(tx, ty)];
    if (data) lists[field]!.push(Math.max(0, data[(py - ty * ELEVATION_TILE) * ELEVATION_TILE + px - tx * ELEVATION_TILE]!));
  }
  return lists.map(reliefOf);
}
