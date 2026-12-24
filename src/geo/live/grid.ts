/**
 * Hexagonal grid fixed to the world: when panning, every field keeps its location. Every zoom level has its
 * own grid, computation is done in blocks of 8 × 8 fields.
 */
import { boardSize, fieldAt, fieldCenter, HEX_MM, HEX_RADIUS, type Field, type Point } from '../../core/hex.ts';
import { nominalKm, parallelLength, projectionOf, toMm, toWorld, worldToLonLat, type Frame, type Projection, type Rect } from '../mercator.ts';

/** Fields per block in both directions; even, so that every block has equally shifted rows. */
export const BLOCK = 8;
export const BLOCK_FIELDS = BLOCK * BLOCK;
export const BLOCK_WIDTH = BLOCK * HEX_MM;
export const BLOCK_HEIGHT = BLOCK * 1.5 * HEX_RADIUS;

/** A grid: `origin` is the top left corner of field 0,0, plus the scale. */
export interface Lattice extends Projection {
  id: string;
}

/** Enlargement from one zoom level to the next. */
export const ZOOM_FACTOR = Math.SQRT2;

/** Grid of a zoom level. Higher levels show more detail. */
export const latticeAt = (step: number): Lattice => ({
  id: `${step}`,
  origin: { x: 0, y: 0 },
  worldPerMm: ZOOM_FACTOR ** -step,
});

/** Zoom level closest to this field width (km at 50° latitude). */
export const stepFor = (km: number): number => Math.round(-Math.log(km / nominalKm(1)) / Math.log(ZOOM_FACTOR));

/** Grid of an existing plan whose scale fits no level: field 0,0 is its first field. */
export function latticeOfPlan(frame: Frame): Lattice {
  const { origin, worldPerMm } = projectionOf(frame);
  return { id: `${worldPerMm}|${origin.x}|${origin.y}`, origin, worldPerMm };
}

/** Field width in metres in this row. */
export function metersAt({ origin, worldPerMm }: Lattice, row: number): number {
  const { lat } = worldToLonLat({ x: 0, y: origin.y + fieldCenter(0, row).y * worldPerMm });
  return worldPerMm * HEX_MM * parallelLength(lat);
}

export interface BlockId {
  x: number;
  y: number;
}
/** Rectangle of blocks, both ends included. */
export interface BlockRange {
  from: BlockId;
  to: BlockId;
}

export const blockKey = ({ x, y }: BlockId): string => `${x},${y}`;
export const blockOf = ({ col, row }: Field): BlockId => ({ x: Math.floor(col / BLOCK), y: Math.floor(row / BLOCK) });
/** Position of a field within its block. */
export const indexInBlock = ({ col, row }: Field): number =>
  (row - BLOCK * Math.floor(row / BLOCK)) * BLOCK + (col - BLOCK * Math.floor(col / BLOCK));
export const fieldInBlock = ({ x, y }: BlockId, index: number): Field => ({
  col: x * BLOCK + (index % BLOCK),
  row: y * BLOCK + Math.floor(index / BLOCK),
});

/** Area of a block including `ring` neighbouring blocks in world coordinates. */
export function blockRect(lattice: Lattice, { x, y }: BlockId, ring = 0): Rect {
  const a = toWorld(lattice, { x: (x - ring) * BLOCK_WIDTH, y: (y - ring) * BLOCK_HEIGHT });
  // Odd rows stick out by half a field, the last one reaches into the next with its tips.
  const b = toWorld(lattice, {
    x: (x + ring + 1) * BLOCK_WIDTH + HEX_MM / 2,
    y: (y + ring + 1) * BLOCK_HEIGHT + HEX_RADIUS / 2,
  });
  return { left: a.x, top: a.y, right: b.x, bottom: b.y };
}

/** All blocks that touch an area in world coordinates. */
export function blocksIn({ origin, worldPerMm }: Lattice, rect: Rect): BlockRange {
  const [width, height] = [BLOCK_WIDTH * worldPerMm, BLOCK_HEIGHT * worldPerMm];
  const [overX, overY] = [(HEX_MM / 2) * worldPerMm, (HEX_RADIUS / 2) * worldPerMm];
  return {
    from: { x: Math.floor((rect.left - overX - origin.x) / width), y: Math.floor((rect.top - overY - origin.y) / height) },
    to: { x: Math.floor((rect.right - origin.x) / width), y: Math.floor((rect.bottom - origin.y) / height) },
  };
}

export function* blocksOf({ from, to }: BlockRange): Generator<BlockId> {
  for (let y = from.y; y <= to.y; y++) for (let x = from.x; x <= to.x; x++) yield { x, y };
}

// ---------- Plan on the grid ----------

/** Grid field under a plan field. `corner` lies under the first plan field, in odd rows too. */
export const fieldUnder = (corner: Field, col: number, row: number): Field => ({
  // If the plan starts in a protruding row, its own odd rows are one field further.
  col: corner.col + col + (corner.row & row & 1),
  row: corner.row + row,
});

/** Centre of a plan with the first field at `corner` in world coordinates. */
export function middleOf(lattice: Lattice, corner: Field, cols: number, rows: number): Point {
  const size = boardSize(cols, rows);
  const first = fieldCenter(corner.col, corner.row);
  return toWorld(lattice, {
    x: first.x - HEX_MM / 2 + size.width / 2,
    y: first.y - HEX_RADIUS + size.height / 2,
  });
}

/**
 * Excerpt of the Earth that a plan with the first field at `corner` shows; `lon` always lies in [-180, 180).
 */
export function frameAt(lattice: Lattice, corner: Field, cols: number, rows: number): Frame {
  const { lat, lon: endless } = worldToLonLat(middleOf(lattice, corner, cols, rows));
  const turned = endless - 360 * Math.floor((endless + 180) / 360);
  // Right at the date line, rounding may lead slightly outside.
  const lon = turned < 180 ? Math.max(-180, turned) : -180;
  return { lat, lon, cols, rows, metersPerField: lattice.worldPerMm * HEX_MM * parallelLength(lat) };
}

/**
 * First field of the plan whose centre is closest to this point in world coordinates: at most half a field
 * off.
 */
export function cornerFor(lattice: Lattice, middle: Point, cols: number, rows: number): Field {
  const size = boardSize(cols, rows);
  const { x, y } = toMm(lattice, middle);
  return fieldAt({ x: x - size.width / 2 + HEX_MM / 2, y: y - size.height / 2 + HEX_RADIUS });
}
