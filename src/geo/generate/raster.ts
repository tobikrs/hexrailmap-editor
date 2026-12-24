/** Fine raster under the plan: area shares, islands and heights per field are counted here. */
import { boardSize, fieldAt, inBoard, type Field, type Point } from '../../core/hex.ts';
import type { Country, ElevationGrid, WaterShape } from './types.ts';

/** Edge length of a raster cell in mm; a field has around 350 cells. */
export const CELL = 0.6;
/** Margin around the plan, so that coasts at the plan edge stay connected. */
export const MARGIN = 12;
export const CELLS_PER_FIELD = (12 * 12 * (Math.sqrt(3) / 2)) / (CELL * CELL);

export const LAND = 0;
export const OCEAN = 1;
export const LAKE = 2;
export const RIVER = 3;
const CODES = { ocean: OCEAN, lake: LAKE, river: RIVER } as const;

export interface Raster {
  width: number;
  height: number;
  /** Field index per cell, -1 outside the plan. */
  field: Int32Array;
  /** LAND, OCEAN, LAKE or RIVER per cell. */
  water: Uint8Array;
}

export const cellCenter = (raster: Raster, index: number): Point => ({
  x: ((index % raster.width) + 0.5) * CELL - MARGIN,
  y: (Math.floor(index / raster.width) + 0.5) * CELL - MARGIN,
});

/** Cell under a point, -1 outside the raster. */
export function cellAt(raster: Pick<Raster, 'width' | 'height'>, p: Point): number {
  const x = Math.floor((p.x + MARGIN) / CELL);
  const y = Math.floor((p.y + MARGIN) / CELL);
  return x < 0 || y < 0 || x >= raster.width || y >= raster.height ? -1 : y * raster.width + x;
}

export function rasterSize(cols: number, rows: number): { width: number; height: number } {
  const size = boardSize(cols, rows);
  return {
    width: Math.ceil((size.width + 2 * MARGIN) / CELL),
    height: Math.ceil((size.height + 2 * MARGIN) / CELL),
  };
}

/** Raster without water, only with the assignment to the fields. */
function emptyRaster(cols: number, rows: number): Raster {
  const size = boardSize(cols, rows);
  const { width, height } = rasterSize(cols, rows);
  const raster: Raster = {
    width,
    height,
    field: new Int32Array(width * height).fill(-1),
    water: new Uint8Array(width * height),
  };
  for (let i = 0; i < raster.field.length; i++) {
    const p = cellCenter(raster, i);
    if (p.x < 0 || p.y < 0 || p.x > size.width || p.y > size.height) continue;
    const { col, row } = fieldAt(p);
    if (inBoard(cols, rows, col, row)) raster.field[i] = row * cols + col;
  }
  return raster;
}

/** Raster whose water consists of exactly whole fields. `waterAt` is also asked next to the plan. */
export function rasterOfFields(cols: number, rows: number, waterAt: (field: Field) => number): Raster {
  const raster = emptyRaster(cols, rows);
  for (let i = 0; i < raster.water.length; i++) raster.water[i] = waterAt(fieldAt(cellCenter(raster, i)));
  return raster;
}

export function buildRaster(cols: number, rows: number, shapes: readonly WaterShape[]): Raster {
  const raster = emptyRaster(cols, rows);
  // Sea before lake before river: where areas overlap, the first kind wins.
  for (const kind of ['river', 'lake', 'ocean'] as const) {
    for (const shape of shapes) {
      if (shape.kind !== kind) continue;
      const { clip } = shape;
      fillRings(raster, shape.rings, (i, x, y) => {
        if (x >= clip.left && x < clip.right && y >= clip.top && y < clip.bottom) {
          raster.water[i] = CODES[kind];
        }
      });
    }
  }
  return raster;
}

/** Calls `paint` for every cell whose centre lies in the area (even-odd rule). */
export function fillRings(
  raster: Pick<Raster, 'width' | 'height'>,
  rings: readonly (readonly Point[])[],
  paint: (cell: number, x: number, y: number) => void,
): void {
  let top = Infinity;
  let bottom = -Infinity;
  for (const ring of rings) {
    for (const p of ring) {
      if (p.y < top) top = p.y;
      if (p.y > bottom) bottom = p.y;
    }
  }
  const first = Math.max(0, Math.ceil((top + MARGIN) / CELL - 0.5));
  const last = Math.min(raster.height - 1, Math.floor((bottom + MARGIN) / CELL - 0.5));
  if (first > last) return;
  const crossings: number[][] = Array.from({ length: last - first + 1 }, () => []);
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      if (a.y === b.y) continue;
      const [upper, lower] = a.y < b.y ? [a, b] : [b, a];
      // Half-open: a vertex on the row centre counts only once.
      const from = Math.max(first, Math.ceil((upper.y + MARGIN) / CELL - 0.5));
      const to = Math.min(last, Math.ceil((lower.y + MARGIN) / CELL - 0.5) - 1);
      for (let row = from; row <= to; row++) {
        const y = (row + 0.5) * CELL - MARGIN;
        crossings[row - first]!.push(
          upper.x + ((y - upper.y) / (lower.y - upper.y)) * (lower.x - upper.x),
        );
      }
    }
  }
  crossings.forEach((xs, k) => {
    const row = first + k;
    const y = (row + 0.5) * CELL - MARGIN;
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const from = Math.max(0, Math.ceil((xs[i]! + MARGIN) / CELL - 0.5));
      const to = Math.min(raster.width - 1, Math.ceil((xs[i + 1]! + MARGIN) / CELL - 0.5) - 1);
      for (let x = from; x <= to; x++) {
        paint(row * raster.width + x, (x + 0.5) * CELL - MARGIN, y);
      }
    }
  });
}

export interface Components {
  /** Number of the connected area per cell, -1 for cells not selected. */
  of: Int32Array;
  /** Area per number in fields. */
  area: number[];
}

/** Connected areas of cells for which `include` is true. */
export function components(raster: Raster, include: (cell: number) => boolean): Components {
  const { width, height } = raster;
  const of = new Int32Array(width * height).fill(-1);
  const area: number[] = [];
  const stack: number[] = [];
  for (let start = 0; start < of.length; start++) {
    if (of[start] !== -1 || !include(start)) continue;
    const id = area.length;
    let count = 0;
    of[start] = id;
    stack.push(start);
    while (stack.length) {
      const cell = stack.pop()!;
      count++;
      const x = cell % width;
      const visit = (other: number) => {
        if (of[other] === -1 && include(other)) {
          of[other] = id;
          stack.push(other);
        }
      };
      if (x > 0) visit(cell - 1);
      if (x < width - 1) visit(cell + 1);
      if (cell >= width) visit(cell - width);
      if (cell < of.length - width) visit(cell + width);
    }
    area.push(count / CELLS_PER_FIELD);
  }
  return { of, area };
}

/** Shares per field: `result[field]` maps each value to its share of the cells of the field. */
export function sharesByField(
  raster: Raster,
  fields: number,
  valueOf: (cell: number) => number,
): Map<number, number>[] {
  const result = Array.from({ length: fields }, () => new Map<number, number>());
  const total = new Uint32Array(fields);
  for (let i = 0; i < raster.field.length; i++) {
    const field = raster.field[i]!;
    if (field < 0) continue;
    total[field]!++;
    const value = valueOf(i);
    const shares = result[field]!;
    shares.set(value, (shares.get(value) ?? 0) + 1);
  }
  result.forEach((shares, field) => {
    for (const [value, count] of shares) shares.set(value, count / total[field]!);
  });
  return result;
}

/** Height at a point, linearly averaged; `NaN` without data. */
export function elevationAt(grid: ElevationGrid, p: Point): number {
  const x = Math.max(0, Math.min(grid.width - 1.001, (p.x - grid.left) / grid.step));
  const y = Math.max(0, Math.min(grid.height - 1.001, (p.y - grid.top) / grid.step));
  const [x0, y0] = [Math.floor(x), Math.floor(y)];
  const [fx, fy] = [x - x0, y - y0];
  const at = (dx: number, dy: number) => grid.data[(y0 + dy) * grid.width + x0 + dx]!;
  return (
    (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy
  );
}

/** Number of the country per cell, -1 without a country. */
export function countryCells(
  raster: Pick<Raster, 'width' | 'height'>,
  countries: readonly Country[],
): Int16Array {
  const cells = new Int16Array(raster.width * raster.height).fill(-1);
  countries.forEach((country, index) => {
    for (const polygon of country.polygons) fillRings(raster, polygon, (i) => (cells[i] = index));
  });
  return cells;
}
