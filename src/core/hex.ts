/**
 * Hex geometry: pointy-top hexagons in horizontal rows, every second row (1, 3, …) shifted right by half a
 * field.
 *
 * Vertices lie on an integer grid (x in half field widths, y in half circumradii). So every vertex and every
 * edge has exactly one key, no matter from which field it is addressed.
 * All lengths in millimetres, the origin is the top left corner of the enclosing rectangle.
 */

export interface Point {
  x: number;
  y: number;
}
export interface Field {
  col: number;
  row: number;
}
/** `"col,row"`, counted from 0. */
export type FieldKey = string;
/** `"x,y"` on the vertex grid. */
export type VertexKey = string;
/** `"x,y|x,y"`, smaller vertex (first x, then y) first. */
export type EdgeKey = string;

/** Distance between opposite edges, which is also the field width. */
export const HEX_MM = 12;
/** Circumradius, which is also the edge length. */
export const HEX_RADIUS = HEX_MM / Math.sqrt(3);
export const DEFAULT_COLS = 32;
export const DEFAULT_ROWS = 24;

const UNIT_X = HEX_MM / 2;
const UNIT_Y = HEX_RADIUS / 2;

/** Vertices clockwise from the top tip; edge i connects vertex i and i+1 and faces neighbour i. */
const CORNERS = [
  [0, -2],
  [1, -1],
  [1, 1],
  [0, 2],
  [-1, 1],
  [-1, -1],
] as const;

/** Directions 0..5: northeast, east, southeast, southwest, west, northwest. */
export const DIRECTIONS = [0, 1, 2, 3, 4, 5] as const;

export const fieldKey = (col: number, row: number): FieldKey => `${col},${row}`;
export const vertexKey = (x: number, y: number): VertexKey => `${x},${y}`;

function parsePair(key: string): [number, number] {
  const comma = key.indexOf(',');
  return [Number(key.slice(0, comma)), Number(key.slice(comma + 1))];
}

export function parseField(key: FieldKey): Field {
  const [col, row] = parsePair(key);
  return { col, row };
}

export const inBoard = (cols: number, rows: number, col: number, row: number): boolean =>
  col >= 0 && row >= 0 && col < cols && row < rows;

export function boardSize(cols: number, rows: number): { width: number; height: number } {
  return {
    width: (cols + (rows > 1 ? 0.5 : 0)) * HEX_MM,
    height: (1.5 * (rows - 1) + 2) * HEX_RADIUS,
  };
}

/** Grid coordinate of the field centre. */
const centerUnits = (col: number, row: number): [number, number] => [
  2 * col + (row & 1) + 1,
  3 * row + 2,
];

export function fieldCenter(col: number, row: number): Point {
  const [x, y] = centerUnits(col, row);
  return { x: x * UNIT_X, y: y * UNIT_Y };
}

export function neighbor(col: number, row: number, direction: number): Field {
  const odd = row & 1;
  switch (direction) {
    case 0:
      return { col: col + odd, row: row - 1 };
    case 1:
      return { col: col + 1, row };
    case 2:
      return { col: col + odd, row: row + 1 };
    case 3:
      return { col: col - 1 + odd, row: row + 1 };
    case 4:
      return { col: col - 1, row };
    default:
      return { col: col - 1 + odd, row: row - 1 };
  }
}

export const neighbors = (col: number, row: number): Field[] =>
  DIRECTIONS.map((d) => neighbor(col, row, d));

/** The six vertices clockwise from the top tip. */
export function fieldVertices(col: number, row: number): VertexKey[] {
  const [cx, cy] = centerUnits(col, row);
  return CORNERS.map(([dx, dy]) => vertexKey(cx + dx, cy + dy));
}

export function edgeBetween(a: VertexKey, b: VertexKey): EdgeKey {
  const [ax, ay] = parsePair(a);
  const [bx, by] = parsePair(b);
  return ax < bx || (ax === bx && ay < by) ? `${a}|${b}` : `${b}|${a}`;
}

/** The edge of a field towards the neighbour in this direction. */
export function fieldEdge(col: number, row: number, direction: number): EdgeKey {
  const v = fieldVertices(col, row);
  return edgeBetween(v[direction]!, v[(direction + 1) % 6]!);
}

export function edgeVertices(edge: EdgeKey): [VertexKey, VertexKey] {
  const bar = edge.indexOf('|');
  return [edge.slice(0, bar), edge.slice(bar + 1)];
}

export function vertexPoint(key: VertexKey): Point {
  const [x, y] = parsePair(key);
  return { x: x * UNIT_X, y: y * UNIT_Y };
}

export function edgeMidpoint(edge: EdgeKey): Point {
  const [a, b] = edgeVertices(edge).map(vertexPoint) as [Point, Point];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** Field with this grid centre; also outside the plan. */
function fieldAtUnits(x: number, y: number): Field {
  const row = (y - 2) / 3;
  return { col: (x - 1 - (row & 1)) / 2, row };
}

/** The two fields at an edge, including those outside the plan. */
export function edgeFields(edge: EdgeKey): [Field, Field] {
  const [a, b] = edgeVertices(edge).map(parsePair) as [[number, number], [number, number]];
  const mx = a[0] + b[0];
  const my = a[1] + b[1];
  // Vertical edge: centres lie left and right, otherwise diagonally above and below.
  const [dx, dy] = a[0] === b[0] ? [2, 0] : [1, b[1] > a[1] ? -3 : 3];
  return [
    fieldAtUnits((mx - dx) / 2, (my - dy) / 2),
    fieldAtUnits((mx + dx) / 2, (my + dy) / 2),
  ];
}

/** The three fields at a vertex, including those outside the plan. */
export function vertexFields(vertex: VertexKey): Field[] {
  const [x, y] = parsePair(vertex);
  return CORNERS.map(([dx, dy]) => [x - dx, y - dy] as const)
    .filter(([cx, cy]) => isCenter(cx, cy))
    .map(([cx, cy]) => fieldAtUnits(cx, cy));
}

function isCenter(x: number, y: number): boolean {
  const row = (y - 2) / 3;
  return Number.isInteger(row) && Number.isInteger((x - 1 - (row & 1)) / 2);
}

/** The three neighbouring vertices in the unbounded grid. */
export function vertexNeighbors(vertex: VertexKey): VertexKey[] {
  const [x, y] = parsePair(vertex);
  // Above the vertex lies either a field centre or a vertical edge.
  const side = isCenter(x, y - 2) ? 1 : -1;
  return [vertexKey(x, y + 2 * side), vertexKey(x - 1, y - side), vertexKey(x + 1, y - side)];
}

/** Edge network: every vertex with its neighbouring vertices. */
export type EdgeNet = Map<VertexKey, VertexKey[]>;

/**
 * Network of all edges for which `allowed` is true. Without it, all edges between two fields of the plan; the
 * outer rim is not included, no river can lie there.
 */
export function edgeNet(
  cols: number,
  rows: number,
  allowed: (a: Field, b: Field) => boolean = () => true,
): EdgeNet {
  const net: EdgeNet = new Map();
  const link = (from: VertexKey, to: VertexKey) => {
    const list = net.get(from);
    if (list) list.push(to);
    else net.set(from, [to]);
  };
  for (let col = 0; col < cols; col++) {
    for (let row = 0; row < rows; row++) {
      const v = fieldVertices(col, row);
      for (let d = 1; d <= 3; d++) {
        const other = neighbor(col, row, d);
        if (!inBoard(cols, rows, other.col, other.row) || !allowed({ col, row }, other)) continue;
        link(v[d]!, v[(d + 1) % 6]!);
        link(v[(d + 1) % 6]!, v[d]!);
      }
    }
  }
  return net;
}

/** Shortest way in the edge network as a sequence of vertices, or `null`. `cost` rates an edge (> 0). */
export function netPath(
  net: EdgeNet,
  from: VertexKey,
  to: VertexKey,
  cost: (a: VertexKey, b: VertexKey) => number = () => 1,
): VertexKey[] | null {
  if (!net.has(from) || !net.has(to)) return null;
  return shortestPath(from, (v) => v === to, (v) => net.get(v) ?? [], cost);
}

/** Dijkstra for small networks (up to a few thousand nodes). */
export function shortestPath(
  from: string,
  isGoal: (node: string) => boolean,
  next: (node: string) => Iterable<string>,
  cost: (a: string, b: string) => number,
): string[] | null {
  const distance = new Map([[from, 0]]);
  const previous = new Map<string, string>();
  const done = new Set<string>();
  const heap = new Heap();
  heap.push(0, from);
  for (let node = heap.pop(); node !== undefined; node = heap.pop()) {
    if (done.has(node)) continue;
    done.add(node);
    if (isGoal(node)) {
      const path = [node];
      for (let p = previous.get(node); p !== undefined; p = previous.get(p)) path.push(p);
      return path.reverse();
    }
    const base = distance.get(node)!;
    for (const other of next(node)) {
      const total = base + cost(node, other);
      if (total < (distance.get(other) ?? Infinity)) {
        distance.set(other, total);
        previous.set(other, node);
        heap.push(total, other);
      }
    }
  }
  return null;
}

class Heap {
  private items: { rank: number; value: string }[] = [];

  push(rank: number, value: string): void {
    const a = this.items;
    let i = a.push({ rank, value }) - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (a[parent]!.rank <= rank) break;
      [a[i], a[parent]] = [a[parent]!, a[i]!];
      i = parent;
    }
  }

  pop(): string | undefined {
    const a = this.items;
    const top = a[0];
    const last = a.pop();
    if (top && last && a.length > 0) {
      a[0] = last;
      for (let i = 0; ; ) {
        let small = i;
        for (const child of [2 * i + 1, 2 * i + 2]) {
          if (child < a.length && a[child]!.rank < a[small]!.rank) small = child;
        }
        if (small === i) break;
        [a[i], a[small]] = [a[small]!, a[i]!];
        i = small;
      }
    }
    return top?.value;
  }
}

/** Field under a point, also outside the plan. */
export function fieldAt(point: Point): Field {
  const guess = Math.round((point.y - HEX_RADIUS) / (1.5 * HEX_RADIUS));
  let best: Field = { col: 0, row: 0 };
  let bestDistance = Infinity;
  for (let row = guess - 1; row <= guess + 1; row++) {
    const col = Math.round((point.x - HEX_MM / 2) / HEX_MM - (row & 1) / 2);
    const c = fieldCenter(col, row);
    const d = (c.x - point.x) ** 2 + (c.y - point.y) ** 2;
    if (d < bestDistance) {
      bestDistance = d;
      best = { col: col + 0, row: row + 0 }; // `+ 0` turns -0 into 0.
    }
  }
  return best;
}

export const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const length2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  const t =
    length2 === 0
      ? 0
      : Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length2));
  return distance(p, { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
}

/** Nearest vertex to a point. */
export function vertexAt(point: Point): { key: VertexKey; distance: number } {
  const { col, row } = fieldAt(point);
  return closest(fieldVertices(col, row), (key) => distance(point, vertexPoint(key)));
}

/** Nearest edge to a point. */
export function edgeAt(point: Point): { key: EdgeKey; distance: number } {
  const { col, row } = fieldAt(point);
  return closest(
    DIRECTIONS.map((d) => fieldEdge(col, row, d)),
    (key) => {
      const [a, b] = edgeVertices(key);
      return distanceToSegment(point, vertexPoint(a), vertexPoint(b));
    },
  );
}

function closest(keys: string[], measure: (key: string) => number) {
  let best = { key: keys[0]!, distance: Infinity };
  for (const key of keys) {
    const d = measure(key);
    if (d < best.distance) best = { key, distance: d };
  }
  return best;
}

/** Distance between two fields in steps. */
export function fieldDistance(a: Field, b: Field): number {
  const cube = (f: Field) => ({ q: f.col - (f.row - (f.row & 1)) / 2, r: f.row });
  const p = cube(a);
  const q = cube(b);
  const dq = p.q - q.q;
  const dr = p.r - q.r;
  return Math.max(Math.abs(dq), Math.abs(dr), Math.abs(dq + dr));
}

/** Fields on the straight line, so that fast brush strokes leave no gaps. */
export function fieldLine(from: Point, to: Point): Field[] {
  const steps = Math.max(1, Math.ceil(distance(from, to) / (HEX_MM / 4)));
  const result = new Map<FieldKey, Field>();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const f = fieldAt({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t });
    result.set(fieldKey(f.col, f.row), f);
  }
  return [...result.values()];
}
