/** Flussläufe: Stücke aus den Kacheln nach Namen zu durchgehenden Linien von der Quelle zur Mündung verbinden. */
import { distance, distanceToSegment, shortestPath, type Point } from '../../core/hex.ts';
import type { Waterway } from './types.ts';

/** Enden, die näher beieinanderliegen (mm), gehören zusammen. */
const JOIN = 1;
/** Punktabstand nach dem Vereinfachen (mm). */
const SPACING = 1.5;

export interface Course {
  name: string;
  kind: Waterway['kind'];
  intermittent: boolean;
  /** In Fließrichtung. */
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

/** Gleichmäßige Punktabstände, erster und letzter Punkt bleiben. */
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
    // Unbenannte Stücke lassen sich nicht sicher verbinden.
    const key = w.name || `#${i}`;
    const list = byName.get(key);
    if (list) list.push(w);
    else byName.set(key, [w]);
  });
  return chain([...byName.values()].flatMap(joinPieces));
}

/**
 * Hängt Läufe aneinander, wo der eine endet und der andere beginnt: Flüsse wechseln an Grenzen und
 * in Seen den Namen. Bei mehreren Oberläufen setzt der längste den Fluss fort.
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
    // Der verlängerte Lauf kann weiter oben noch einen Vorgänger haben.
    i = at - 1;
  }
  return result;
}

function joinPieces(pieces: Waterway[]): Course[] {
  const nodes: Point[] = [];
  const links: Set<number>[] = [];
  /** Kanten in Fließrichtung, um das Ergebnis auszurichten. */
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
      // Nicht mit dem eigenen Nachbarabschnitt kurzschließen.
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
