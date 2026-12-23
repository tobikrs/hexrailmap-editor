/**
 * Der Kartenrand: angeschnittene Felder zwischen dem Plan und seinem rechteckigen Rahmen. Sie
 * gehören nicht zum Spiel und zeigen nur, wie Meer, Gebirge, Grenzen und Flüsse weitergehen.
 * Gelände und Grenzen lassen sich dort trotzdem ändern.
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

/** Randfelder: außerhalb des Plans, aber zum Teil innerhalb des Rahmens. */
export function inRim(cols: number, rows: number, col: number, row: number): boolean {
  if (inBoard(cols, rows, col, row) || row < -1 || row > rows) return false;
  // Ungerade Zeilen sind ein halbes Feld nach rechts gerückt, ihnen fehlt links ein halbes.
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

/** Bei Gleichstand gewinnt das Auffälligere, damit am Meer keine weißen Zacken entstehen. */
const PRIORITY: readonly Terrain[] = ['sea', 'lake', 'hill', 'land'];

/** Was die meisten Nachbarn im Plan haben. `priority` nennt alle Arten, die wichtigste zuerst. */
export function rimVote<T>(
  inside: (col: number, row: number) => T | undefined,
  priority: readonly T[],
  col: number,
  row: number,
): T {
  const votes = new Map<T, number>();
  for (const n of neighbors(col, row)) {
    const kind = inside(n.col, n.row);
    // Der Nachbar in derselben Zeile entscheidet, wenn alle verschieden sind.
    if (kind !== undefined) votes.set(kind, (votes.get(kind) ?? 0) + (n.row === row ? 1.5 : 1));
  }
  const count = (kind: T) => votes.get(kind) ?? 0;
  return priority.reduce((best, kind) => (count(kind) > count(best) ? kind : best));
}

/** Was ein Randfeld von allein zeigt. */
export const automaticRim = (plan: Plan, col: number, row: number): Terrain =>
  rimVote((c, r) => terrainAt(plan, c, r), PRIORITY, col, row);

/** Gelände im Plan oder am Rand, `undefined` außerhalb des Rahmens. */
export function surfaceAt(plan: Plan, col: number, row: number): Terrain | undefined {
  const inside = terrainAt(plan, col, row);
  if (inside || !inRim(plan.cols, plan.rows, col, row)) return inside;
  return plan.rim.get(fieldKey(col, row)) ?? automaticRim(plan, col, row);
}

/** Gibt Randfeldern ein Gelände. Gespeichert wird nur, was vom Automatischen abweicht. */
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

/**
 * Eine Grenze liegt auf jeder Kante innerhalb des Rahmens, auch am Kartenrand, nur nicht am
 * Wasser. Sie darf offen enden.
 */
export function canCarryBorder(plan: Plan, edge: EdgeKey): boolean {
  const fields = edgeFields(edge);
  const dry = fields.every(({ col, row }) => {
    const terrain = surfaceAt(plan, col, row);
    return terrain !== undefined && !isWater(terrain);
  });
  if (!dry) return false;
  if (fields.some(({ col, row }) => inBoard(plan.cols, plan.rows, col, row))) return true;
  // Zwischen zwei Randfeldern liegt die Kante meist hinter dem Rahmen.
  const { width, height } = boardSize(plan.cols, plan.rows);
  const { x, y } = edgeMidpoint(edge);
  return x > 0 && y > 0 && x < width && y < height;
}

/**
 * Linien, die an der Plankante enden, laufen noch bis zum Rahmen: je Ende eine Kante zwischen
 * letztem Feld und Randfeld. Führen zwei dorthin, die, die das Zickzack fortsetzt. Am Wasser ist
 * die Linie schon angekommen.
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
 * Verlängerungen der Grenzen aus dem Spielfeld. Geht dort am Rand schon eine gezeichnete Grenze
 * weiter (Generator, alte Dateien, von Hand), bleibt es bei dieser.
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

/** Umriss eines Feldes; Randfelder sind am Rahmen abgeschnitten. */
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
