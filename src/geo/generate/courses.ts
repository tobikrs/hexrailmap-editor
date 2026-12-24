/** River courses: connect pieces from the tiles by name into continuous lines from source to mouth. */
import { distance, distanceToSegment, shortestPath, type Point } from '../../core/hex.ts';
import type { Waterway } from './types.ts';

/** Ends closer to each other than this (mm) belong together. */
const JOIN = 1;
/** Point spacing after simplifying (mm). */
const SPACING = 1.5;

export interface Course {
  name: string;
  kind: Waterway['kind'];
  intermittent: boolean;
  /** In the direction of flow. */
  points: Point[];
  length: number;
}

export const lineLength = (points: readonly Point[]): number =>
  points.reduce((sum, p, i) => (i ? sum + distance(points[i - 1]!, p) : 0), 0);

export function distanceToLine(p: Point, line: readonly Point[]): number {
  let best = line.length === 1 ? distance(p, line[0]!) : Infinity;
  for (let i = 1; i < line.length; i++) {
    best = Math.min(best, distanceToSegment(p, line[i - 1]!, line[i]!));
  }
  return best;
}

/** Even point spacing, the first and last point stay. */
export function resample(points: readonly Point[], spacing: number): Point[] {
  const result = [points[0]!];
  let rest = spacing;
  for (let i = 1; i < points.length; i++) {
    let a = points[i - 1]!;
    const b = points[i]!;
    let left = distance(a, b);
    while (left > rest) {
      const t = rest / left;
      a = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      result.push(a);
      left -= rest;
      rest = spacing;
    }
    rest -= left;
  }
  result.push(points.at(-1)!);
  return result;
}

export function buildCourses(waterways: readonly Waterway[]): Course[] {
  const byName = new Map<string, Waterway[]>();
  waterways.forEach((w, i) => {
    // Unnamed pieces cannot be connected safely.
    const key = w.name || `#${i}`;
    const list = byName.get(key);
    if (list) list.push(w);
    else byName.set(key, [w]);
  });
  return chain([...byName.values()].flatMap(joinPieces));
}

/**
 * Joins courses where one ends and the other begins: rivers change their name at borders and in lakes. With
 * several headwaters, the longest continues the river.
 */
function chain(courses: Course[]): Course[] {
  const result = [...courses].sort((a, b) => b.length - a.length);
  for (let i = 0; i < result.length; i++) {
    const lower = result[i]!;
    const upper = result.findIndex(
      (c) => c !== lower && distance(c.points.at(-1)!, lower.points[0]!) < JOIN,
    );
    if (upper < 0) continue;
    const [first] = result.splice(upper, 1);
    const longer = (first!.name && first!.length > lower.length) || !lower.name ? first! : lower;
    const at = result.indexOf(lower);
    result[at] = {
      ...longer,
      points: [...first!.points, ...lower.points],
      length: first!.length + lower.length,
    };
    // The extended course may still have a predecessor further upstream.
    i = at - 1;
  }
  return result;
}

function joinPieces(pieces: Waterway[]): Course[] {
  const nodes: Point[] = [];
  const links: Set<number>[] = [];
  /** Edges in the direction of flow, to orient the result. */
  const downstream = new Set<string>();
  const ends: number[] = [];
  const link = (a: number, b: number) => {
    links[a]!.add(b);
    links[b]!.add(a);
  };
  const pieceOf: number[] = [];
  for (const [number, piece] of pieces.entries()) {
    let previous = -1;
    for (const p of resample(piece.points, SPACING)) {
      const id = nodes.push(p) - 1;
      links.push(new Set());
      pieceOf.push(number);
      if (previous >= 0) {
        link(previous, id);
        downstream.add(`${previous}>${id}`);
      } else ends.push(id);
      previous = id;
    }
    ends.push(previous);
  }
  for (const end of ends) {
    let best = -1;
    let least = JOIN;
    for (let other = 0; other < nodes.length; other++) {
      if (other === end || links[end]!.has(other)) continue;
      const d = distance(nodes[end]!, nodes[other]!);
      // Do not short-circuit with its own neighbouring section.
      const own = pieceOf[other] === pieceOf[end] && Math.abs(other - end) <= 3;
      if (d < least && !own) [best, least] = [other, d];
    }
    if (best >= 0) link(end, best);
  }

  const seen = new Set<number>();
  const courses: Course[] = [];
  for (const start of ends) {
    if (seen.has(start)) continue;
    const reach = distancesFrom(start, nodes, links);
    for (const id of reach.keys()) seen.add(id);
    const a = farthest(reach);
    const b = farthest(distancesFrom(a, nodes, links));
    const path = shortestPath(
      String(a),
      (id) => id === String(b),
      (id) => [...links[Number(id)]!].map(String),
      (p, q) => 1e-6 + distance(nodes[Number(p)]!, nodes[Number(q)]!),
    )!.map(Number);
    let direction = 0;
    path.forEach((id, i) => {
      if (!i) return;
      if (downstream.has(`${path[i - 1]}>${id}`)) direction++;
      if (downstream.has(`${id}>${path[i - 1]}`)) direction--;
    });
    if (direction < 0) path.reverse();
    const points = path.map((id) => nodes[id]!);
    const { name, kind } = pieces[0]!;
    courses.push({
      name,
      kind,
      intermittent: pieces.filter((p) => p.intermittent).length * 2 > pieces.length,
      points,
      length: lineLength(points),
    });
  }
  return courses;
}

function distancesFrom(start: number, nodes: readonly Point[], links: readonly Set<number>[]) {
  const found = new Map([[start, 0]]);
  const queue = [start];
  for (const id of queue) {
    for (const other of links[id]!) {
      if (found.has(other)) continue;
      found.set(other, found.get(id)! + distance(nodes[id]!, nodes[other]!));
      queue.push(other);
    }
  }
  return found;
}

function farthest(distances: Map<number, number>): number {
  let best = -1;
  let most = -1;
  for (const [id, d] of distances) if (d > most) [best, most] = [id, d];
  return best;
}
