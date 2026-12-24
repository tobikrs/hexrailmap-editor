/**
 * The map rim: cut-off fields between the plan and its rectangular frame. They are not part of the game and
 * only show how sea, mountains, borders and rivers continue. Terrain and borders can still be changed there.
 */
import {
  boardSize,
  distance,
  edgeBetween,
  edgeFields,
  edgeMidpoint,
  edgeVertices,
  fieldKey,
  fieldVertices,
  inBoard,
  neighbors,
  vertexFields,
  vertexNeighbors,
  vertexPoint,
  type EdgeKey,
  type Field,
  type Point,
  type VertexKey,
} from './hex.ts';
import { isWater, terrainAt, type Plan, type Terrain } from './plan.ts';

/** Rim fields: outside the plan, but partly inside the frame. */
export function inRim(cols: number, rows: number, col: number, row: number): boolean {
  if (inBoard(cols, rows, col, row) || row < -1 || row > rows) return false;
  // Odd rows are shifted right by half a field, so they lack a half on the left.
  const first = row & 1 ? -1 : 0;
  return col >= first && col <= first + cols;
}

export function rimFields(cols: number, rows: number): Field[] {
  const fields: Field[] = [];
  for (let row = -1; row <= rows; row++) {
    for (let col = -1; col <= cols; col++) if (inRim(cols, rows, col, row)) fields.push({ col, row });
  }
  return fields;
}

/** On a tie the more conspicuous one wins, so that no white spikes appear by the sea. */
const PRIORITY: readonly Terrain[] = ['sea', 'lake', 'hill', 'land'];

/** What most neighbours in the plan have. `priority` names all kinds, the most important first. */
export function rimVote<T>(
  inside: (col: number, row: number) => T | undefined,
  priority: readonly T[],
  col: number,
  row: number,
): T {
  const votes = new Map<T, number>();
  for (const n of neighbors(col, row)) {
    const kind = inside(n.col, n.row);
    // The neighbour in the same row decides if all are different.
    if (kind !== undefined) votes.set(kind, (votes.get(kind) ?? 0) + (n.row === row ? 1.5 : 1));
  }
  const count = (kind: T) => votes.get(kind) ?? 0;
  return priority.reduce((best, kind) => (count(kind) > count(best) ? kind : best));
}

/** What a rim field shows by itself. */
export const automaticRim = (plan: Plan, col: number, row: number): Terrain =>
  rimVote((c, r) => terrainAt(plan, c, r), PRIORITY, col, row);

/** Terrain in the plan or on the rim, `undefined` outside the frame. */
export function surfaceAt(plan: Plan, col: number, row: number): Terrain | undefined {
  const inside = terrainAt(plan, col, row);
  if (inside || !inRim(plan.cols, plan.rows, col, row)) return inside;
  return plan.rim.get(fieldKey(col, row)) ?? automaticRim(plan, col, row);
}

/** Gives rim fields a terrain. Only what deviates from the automatic state is stored. */
export function withRim(plan: Plan, cells: Iterable<readonly [Field, Terrain]>): Plan {
  let rim: Map<string, Terrain> | null = null;
  for (const [{ col, row }, terrain] of cells) {
    if (!inRim(plan.cols, plan.rows, col, row)) continue;
    const key = fieldKey(col, row);
    const wanted = automaticRim(plan, col, row) === terrain ? undefined : terrain;
    if ((rim ?? plan.rim).get(key) === wanted) continue;
    rim ??= new Map(plan.rim);
    if (wanted) rim.set(key, wanted);
    else rim.delete(key);
  }
  return rim ? { ...plan, rim } : plan;
}

/** A border lies on any edge inside the frame, on the map rim too, only not on water. It may end open. */
export function canCarryBorder(plan: Plan, edge: EdgeKey): boolean {
  const fields = edgeFields(edge);
  const dry = fields.every(({ col, row }) => {
    const terrain = surfaceAt(plan, col, row);
    return terrain !== undefined && !isWater(terrain);
  });
  if (!dry) return false;
  if (fields.some(({ col, row }) => inBoard(plan.cols, plan.rows, col, row))) return true;
  // Between two rim fields the edge mostly lies beyond the frame.
  const { width, height } = boardSize(plan.cols, plan.rows);
  const { x, y } = edgeMidpoint(edge);
  return x > 0 && y > 0 && x < width && y < height;
}

/**
 * Lines that end at the plan edge still run up to the frame: per end, one edge between the last field and the
 * rim field. If two lead there, the one that continues the zigzag. At water the line has already arrived.
 */
function tails(
  plan: Plan,
  lines: ReadonlySet<EdgeKey>,
  edges: readonly EdgeKey[],
  done: (end: VertexKey, edge: EdgeKey) => boolean = () => false,
): EdgeKey[] {
  const { width, height } = boardSize(plan.cols, plan.rows);
  const onFrame = (v: string) => {
    const { x, y } = vertexPoint(v);
    return Math.min(x, y, width - x, height - y) < 1e-6;
  };
  return edges.flatMap((edge) => {
    const ends = edgeVertices(edge);
    return ends.flatMap((end, i) => {
      const outside = vertexFields(end).filter((f) => !inBoard(plan.cols, plan.rows, f.col, f.row));
      const [rim] = outside;
      if (outside.length !== 1 || isWater(surfaceAt(plan, rim!.col, rim!.row)) || done(end, edge)) return [];
      const start = ends[1 - i]!;
      const before = vertexNeighbors(start).find((v) => v !== end && lines.has(edgeBetween(start, v)));
      const origin = vertexPoint(before ?? start);
      const reach = (v: string) => distance(origin, vertexPoint(v));
      const [a, b] = vertexNeighbors(end).filter((v) => v !== start && onFrame(v));
      if (!a) return [];
      return [edgeBetween(end, b && reach(b) > reach(a) + 1e-6 ? b : a)];
    });
  });
}

export const riverTails = (plan: Plan): EdgeKey[] => tails(plan, plan.rivers, [...plan.rivers]);

/**
 * Extensions of the borders out of the playing area. If a drawn border already continues there on the rim
 * (generator, old files, by hand), that one stays.
 */
export function borderTails(plan: Plan): EdgeKey[] {
  const inside = [...plan.borders].filter((edge) =>
    edgeFields(edge).every((f) => inBoard(plan.cols, plan.rows, f.col, f.row)),
  );
  const { width, height } = boardSize(plan.cols, plan.rows);
  return tails(plan, plan.borders, inside, (end, edge) => {
    const { x, y } = vertexPoint(end);
    if (Math.min(x, y, width - x, height - y) < 1e-6) return true;
    return vertexNeighbors(end).some((v) => {
      const other = edgeBetween(end, v);
      return other !== edge && plan.borders.has(other);
    });
  });
}

/** Outline of a field; rim fields are cut off at the frame. */
export function visibleOutline(cols: number, rows: number, { col, row }: Field): Point[] {
  const corners = fieldVertices(col, row).map(vertexPoint);
  if (inBoard(cols, rows, col, row)) return corners;
  const { width, height } = boardSize(cols, rows);
  const sides: ((p: Point) => number)[] = [(p) => p.x, (p) => width - p.x, (p) => p.y, (p) => height - p.y];
  return sides.reduce(
    (shape, inner) =>
      shape.flatMap((a, i) => {
        const b = shape[(i + 1) % shape.length]!;
        const [from, to] = [inner(a), inner(b)];
        const t = from / (from - to);
        const cut = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        const crosses = Math.min(from, to) < -1e-6 && Math.max(from, to) > 1e-6;
        return [...(from >= -1e-6 ? [a] : []), ...(crosses ? [cut] : [])];
      }),
    corners,
  );
}
