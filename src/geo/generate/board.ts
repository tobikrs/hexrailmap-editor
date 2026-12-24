/** Plan grid with field index (`row * cols + col`) instead of keys, for fast loops. */
import { fieldAt, fieldCenter, fieldKey, inBoard, neighbors, type Point } from '../../core/hex.ts';

export interface Board {
  cols: number;
  rows: number;
  size: number;
  /** Neighbouring fields inside the plan. */
  near: readonly (readonly number[])[];
  center: readonly Point[];
}

export function createBoard(cols: number, rows: number): Board {
  const size = cols * rows;
  const near: number[][] = [];
  const center: Point[] = [];
  for (let i = 0; i < size; i++) {
    const [col, row] = [i % cols, Math.floor(i / cols)];
    center.push(fieldCenter(col, row));
    near.push(
      neighbors(col, row)
        .filter((n) => inBoard(cols, rows, n.col, n.row))
        .map((n) => n.row * cols + n.col),
    );
  }
  return { cols, rows, size, near, center };
}

export const keyOf = (board: Board, index: number): string =>
  fieldKey(index % board.cols, Math.floor(index / board.cols));

/** Field under a point, -1 outside the plan. */
export function indexAt(board: Board, p: Point): number {
  const { col, row } = fieldAt(p);
  return inBoard(board.cols, board.rows, col, row) ? row * board.cols + col : -1;
}

/** Connected groups of selected fields: group number per field (-1 = not selected) and lists. */
export function groupFields(
  board: Board,
  include: (field: number) => boolean,
): { of: Int32Array; groups: number[][] } {
  const of = new Int32Array(board.size).fill(-1);
  const groups: number[][] = [];
  for (let start = 0; start < board.size; start++) {
    if (of[start] !== -1 || !include(start)) continue;
    const group = [start];
    of[start] = groups.length;
    for (const field of group) {
      for (const n of board.near[field]!) {
        if (of[n] !== -1 || !include(n)) continue;
        of[n] = groups.length;
        group.push(n);
      }
    }
    groups.push(group);
  }
  return { of, groups };
}

/** Steps from a field to all reachable ones; `next` delivers the neighbours with costs. */
export function fieldDistances(
  board: Board,
  from: readonly number[],
  allowed: (field: number) => boolean,
  links: readonly { from: number; to: number; cost: number }[] = [],
): Float64Array {
  const distance = new Float64Array(board.size).fill(Infinity);
  // Bucket-wise search: all costs are whole steps.
  const buckets: number[][] = [[...from]];
  for (const f of from) distance[f] = 0;
  for (let d = 0; d < buckets.length; d++) {
    for (const field of buckets[d] ?? []) {
      if (distance[field] !== d) continue;
      const reach = (other: number, cost: number) => {
        const total = d + cost;
        if (total >= distance[other]!) return;
        distance[other] = total;
        (buckets[total] ??= []).push(other);
      };
      for (const n of board.near[field]!) if (allowed(n)) reach(n, 1);
      for (const link of links) {
        const cost = Math.max(1, Math.round(link.cost));
        if (link.from === field) reach(link.to, cost);
        if (link.to === field) reach(link.from, cost);
      }
    }
    // `??=` leaves gaps; `length` counts them, the access above catches them.
  }
  return distance;
}

export const mean = (values: readonly number[]): number =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
