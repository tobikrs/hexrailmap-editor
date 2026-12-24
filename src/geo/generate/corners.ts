/** Lays lines onto the edge network by following the nearest field vertex in each case. */
import { distance, fieldAt, fieldCenter, fieldVertices, type Point, type VertexKey } from '../../core/hex.ts';

/**
 * Sequence of the nearest vertices along a line. It depends only on the course, never on the excerpt. Loops
 * are dropped: the path touches no vertex twice.
 */
export function cornersAlong(points: readonly Point[]): VertexKey[] {
  const path: VertexKey[] = [];
  const seen = new Map<VertexKey, number>();
  const push = (v: VertexKey) => {
    const at = seen.get(v);
    if (at !== undefined) {
      for (const old of path.splice(at + 1)) seen.delete(old);
      return;
    }
    seen.set(v, path.length);
    path.push(v);
  };
  const step = (p: Point, before: Point | null, depth: number): void => {
    const { col, row } = fieldAt(p);
    const corners = fieldVertices(col, row);
    const c = fieldCenter(col, row);
    const sixth = Math.floor(Math.atan2(p.x - c.x, c.y - p.y) / (Math.PI / 3) + 0.5);
    const to = ((sixth % 6) + 6) % 6;
    const last = path.at(-1);
    if (last === undefined) return push(corners[to]!);
    if (corners[to] === last) return;
    const from = corners.indexOf(last);
    if (from < 0) {
      // The last vertex does not belong to this field: approach in smaller steps.
      if (before && depth < 8) {
        const half = { x: (p.x + before.x) / 2, y: (p.y + before.y) / 2 };
        step(half, before, depth + 1);
        step(p, half, depth + 1);
      } else push(corners[to]!);
      return;
    }
    // The shorter way around the field.
    const turn = (to - from + 6) % 6 <= 3 ? 1 : 5;
    for (let i = from; i !== to; ) push(corners[(i = (i + turn) % 6)]!);
  };
  points.forEach((p, i) => {
    const before = points[i - 1];
    if (!before) return step(p, null, 0);
    const parts = Math.max(1, Math.ceil(distance(before, p) / 2));
    const at = (t: number) => ({ x: before.x + (p.x - before.x) * t, y: before.y + (p.y - before.y) * t });
    for (let k = 1; k <= parts; k++) step(at(k / parts), at((k - 1) / parts), 0);
  });
  return path;
}
