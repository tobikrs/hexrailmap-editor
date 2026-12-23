/** Linien auf das Kantennetz legen, indem sie der jeweils nächsten Feldecke folgen. */
import { distance, fieldAt, fieldCenter, fieldVertices, type Point, type VertexKey } from '../../core/hex.ts';

/**
 * Folge der nächsten Ecken entlang einer Linie. Sie hängt nur vom Verlauf ab, nie vom Ausschnitt.
 * Schleifen entfallen: Der Weg berührt keine Ecke zweimal, außer mit `loops`.
 */
export function cornersAlong(points: readonly Point[], loops = false): VertexKey[] {
  const path: VertexKey[] = [];
  const seen = new Map<VertexKey, number>();
  const push = (v: VertexKey) => {
    const at = loops ? undefined : seen.get(v);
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
      // Die letzte Ecke gehört nicht zu diesem Feld: in kleineren Schritten nähern.
      if (before && depth < 8) {
        const half = { x: (p.x + before.x) / 2, y: (p.y + before.y) / 2 };
        step(half, before, depth + 1);
        step(p, half, depth + 1);
      } else push(corners[to]!);
      return;
    }
    // Auf dem kürzeren Weg um das Feld.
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
