/**
 * Lays river courses onto the edge network. Far out they come by rank from the list of large rivers and
 * follow the nearest field vertex; close up, the generator searches for the courses from the map tiles the
 * way that comes closest to the real course without them crossing.
 */
import {
  distance,
  edgeBetween,
  edgeFields,
  edgeMidpoint,
  edgeNet,
  edgeVertices,
  HEX_MM,
  shortestPath,
  vertexFields,
  vertexPoint,
  type EdgeKey,
  type EdgeNet,
  type Field,
  type Point,
  type VertexKey,
} from '../../core/hex.ts';
import { isWater, type Terrain } from '../../core/plan.ts';
import { indexAt, type Board } from './board.ts';
import { cornersAlong } from './corners.ts';
import { distanceToLine, lineLength, type Course } from './courses.ts';
import { LAST_RANK, type LargeRivers } from './types.ts';

/** River edges per land field at normal river density. */
const EDGES_PER_FIELD = 0.36;
/** Shortest river stretch in the plan, in fields. */
const MIN_LENGTH = 3.5;
/** On average a course may not deviate from the real river by more than this many fields. */
const MAX_DEVIATION = 0.75;
/** A course may end this many fields short of a body of water and still count as a tributary. */
const MOUTH_GAP = 1.2;
/**
 * A river from the list that ends short of the sea continues to the water for this many edges: around three
 * fields.
 */
const MOUTH_STEPS = 6;
/** This close (in fields) a river from the list runs next to the same river from the tiles. */
const SAME_RIVER = 0.75;
const KIND_WEIGHT = { river: 1, canal: 0.45, stream: 0.5 } as const;

/** Where a river section starts or ends. */
type End =
  | { type: 'free' }
  | { type: 'border' }
  | { type: 'water' }
  | { type: 'joins'; course: Course };

interface Section {
  points: Point[];
  start: End;
  end: End;
}

export interface RiverResult {
  edges: Set<EdgeKey>;
  /** Names of the rivers taken over. */
  names: string[];
  /**
   * Mouths that according to the data lie on water within the excerpt, and how many of them do so on the
   * plan. Only for courses from the tiles.
   */
  mouths: Mouths;
}

export interface Mouths {
  expected: number;
  reached: number;
  /** Rivers whose mouth does not lie on water. */
  missed: string[];
}

export interface RiverInput {
  board: Board;
  terrain: readonly Terrain[];
  courses: readonly Course[];
  /** Large rivers by rank; `null` where only `courses` apply. */
  large: LargeRivers | null;
  /** Fixed edges; then nothing is chosen. */
  given?: Iterable<EdgeKey> | undefined;
  density: number;
  /** Water share per field according to the data. */
  waterShare: ArrayLike<number>;
  /** Land per field; rivers preferably follow the border where they do so in reality. */
  country: readonly (string | null)[];
  /** Is there, according to the data, a sea or lake at most `reach` millimetres away? */
  nearWater: (p: Point, reach: number) => boolean;
}

/** Rank of the river list for a river density: half or double density shifts it by two steps. */
export const shiftedRank = (rank: number, density: number): number => rank + Math.round(2 * Math.log2(density));

export function layRivers(input: RiverInput): RiverResult {
  const { board, terrain, courses, large, given, density } = input;
  const result: RiverResult = {
    edges: new Set(),
    names: [],
    mouths: { expected: 0, reached: 0, missed: [] },
  };
  if (given) {
    const router = new Router(input);
    result.edges = new Set([...given].filter((edge) => router.carries(edge)));
    return result;
  }
  if (density <= 0) return result;

  const landFields = terrain.filter((t) => !isWater(t)).length;
  let budget = landFields * EDGES_PER_FIELD * density;
  const router = new Router(input);
  const tried = new Set<Course>();

  if (large) {
    const rank = shiftedRank(large.rank, density);
    const rivers = large.rivers.filter((r) => r.rank <= rank).map((r) => router.follow(r.name, r.points));
    router.reachWater();
    for (const course of courses) {
      const inside = course.points.filter((p) => isLand(board, terrain, p));
      const beside = inside.filter((p) => rivers.some((r) => distanceToLine(p, r.points) < SAME_RIVER * HEX_MM));
      if (beside.length * 2 <= inside.length) continue;
      tried.add(course);
      if (course.name) result.names.push(course.name);
    }
    // Whatever is needed beyond what the list provides comes from the tiles.
    budget = rank > LAST_RANK ? landFields * EDGES_PER_FIELD * (density - 1) : 0;
  }

  const candidates = courses
    .map((course) => {
      const inside = course.points.filter((p) => isLand(board, terrain, p));
      const length = (inside.length / course.points.length) * course.length;
      // If the river flows out beyond the edge, it is larger than the excerpt shows.
      const through = course.points.some((p) => indexAt(board, p) < 0) ? 1.25 : 1;
      const weight = KIND_WEIGHT[course.kind] * (course.intermittent ? 0.35 : 1);
      return { course, length, score: length * weight * through };
    })
    .filter((c) => c.length >= (MIN_LENGTH * HEX_MM) / Math.sqrt(density) && c.course.name !== '')
    .sort((a, b) => b.score - a.score || a.course.name.localeCompare(b.course.name));

  const receivers = new Map(
    candidates.map(({ course }) => [course, receiverOf(course, candidates.map((c) => c.course))]),
  );
  const lay = (course: Course): void => {
    if (tried.has(course)) return;
    tried.add(course);
    // First the main river, then the tributary: this way the mouth finds its target.
    const receiver = receivers.get(course);
    if (receiver) lay(receiver);
    const laid = router.lay(course);
    if (laid === 0) return;
    budget -= laid;
    result.names.push(course.name);
  };
  for (const { course } of candidates) {
    if (budget <= 0) break;
    lay(course);
  }
  // Very far out, rivers have no names in the tiles, English ones in the list.
  if (large && result.names.length === 0) result.names = router.names;
  result.edges = large ? withoutStubs(router.edges) : router.edges;
  result.mouths = router.mouths;
  return result;
}

/** Single edges between two bodies of water would look like a mistake. */
function withoutStubs(edges: ReadonlySet<EdgeKey>): Set<EdgeKey> {
  const ends = new Map<VertexKey, number>();
  for (const v of [...edges].flatMap(edgeVertices)) ends.set(v, (ends.get(v) ?? 0) + 1);
  return new Set([...edges].filter((edge) => edgeVertices(edge).some((v) => ends.get(v)! > 1)));
}

const isLand = (board: Board, terrain: readonly Terrain[], p: Point): boolean => {
  const field = indexAt(board, p);
  return field >= 0 && !isWater(terrain[field]!);
};

/** River into which this one flows. */
function receiverOf(course: Course, others: readonly Course[]): Course | null {
  const mouth = course.points.at(-1)!;
  let best: Course | null = null;
  let least = 0.4 * HEX_MM;
  for (const other of others) {
    if (other === course) continue;
    const d = distanceToLine(mouth, other.points);
    if (d < least) [best, least] = [other, d];
  }
  return best;
}

/** Way from the mouth to the nearest water, at most `MOUTH_STEPS` edges, otherwise empty. */
export function wayToWater(
  mouth: VertexKey,
  isShore: (vertex: VertexKey) => boolean,
  next: (vertex: VertexKey) => readonly VertexKey[],
  waterShare: (field: Field) => number,
): EdgeKey[] {
  const near = new Set([mouth]);
  let front = [mouth];
  for (let step = 0; step < MOUTH_STEPS; step++) {
    front = front.filter((v) => !isShore(v)).flatMap(next).filter((v) => !near.has(v) && near.add(v));
  }
  const wet = (edge: EdgeKey) => edgeFields(edge).reduce((sum, f) => sum + waterShare(f), 0) / 2;
  const way = shortestPath(
    mouth,
    isShore,
    (v) => next(v).filter((n) => near.has(n)),
    (a, b) => 1 - 0.6 * wet(edgeBetween(a, b)),
  );
  if (!way || way.length - 1 > MOUTH_STEPS) return [];
  return way.slice(1).map((v, i) => edgeBetween(way[i]!, v));
}

class Router {
  readonly edges = new Set<EdgeKey>();
  readonly mouths: Mouths = { expected: 0, reached: 0, missed: [] };
  readonly #input: RiverInput;
  readonly #net: EdgeNet;
  /** Vertices on water. */
  readonly #shore = new Set<VertexKey>();
  /** Vertices at the edge of the network: there a river leaves the plan. */
  readonly #border = new Set<VertexKey>();
  /** Vertices of the rivers already laid, per course. */
  readonly #used = new Map<VertexKey, Course>();
  /** Open ends to which another river may connect. */
  readonly #open = new Set<VertexKey>();
  readonly #laid = new Set<Course>();
  /** Paths of the rivers from the list, in the direction of flow. */
  readonly #paths: VertexKey[][] = [];

  constructor(input: RiverInput) {
    this.#input = input;
    const { board, terrain } = input;
    const index = (f: Field) =>
      f.col < 0 || f.row < 0 || f.col >= board.cols || f.row >= board.rows
        ? -1
        : f.row * board.cols + f.col;
    const dry = (f: Field) => !isWater(terrain[index(f)]!);
    this.#net = edgeNet(board.cols, board.rows, (a, b) => dry(a) && dry(b));
    for (const vertex of this.#net.keys()) {
      const around = vertexFields(vertex).map(index);
      if (around.includes(-1)) this.#border.add(vertex);
      if (around.some((i) => i >= 0 && isWater(terrain[i]!))) this.#shore.add(vertex);
    }
  }

  /** Whether a river may lie on this edge: between two land fields of the plan. */
  carries(edge: EdgeKey): boolean {
    const [a, b] = edgeVertices(edge);
    return this.#net.get(a)?.includes(b) ?? false;
  }

  get names(): string[] {
    return [...new Set([...this.#used.values()].map((course) => course.name).filter(Boolean))];
  }

  /**
   * Lays a river from the list. It follows the nearest vertex and therefore does not depend on the excerpt.
   */
  follow(name: string, points: Point[]): Course {
    const course: Course = { name, kind: 'river', intermittent: false, points, length: lineLength(points) };
    const path = cornersAlong(points);
    path.slice(1).forEach((v, i) => {
      const edge = edgeBetween(path[i]!, v);
      if (!this.carries(edge)) return;
      this.edges.add(edge);
      for (const end of [path[i]!, v]) if (!this.#used.has(end)) this.#used.set(end, course);
    });
    this.#laid.add(course);
    if (path.length > 1) this.#paths.push(path);
    return course;
  }

  /**
   * In wide estuaries the list stops, for instance with the Elbe in Hamburg. If a river ends just short of
   * the water, it continues there, preferably through fields in which the estuary lies.
   */
  reachWater(): void {
    const { board, waterShare } = this.#input;
    // Where another river starts or passes through, there is no mouth.
    const passed = new Set(this.#paths.flatMap((path) => path.slice(0, -1)));
    for (const mouth of new Set(this.#paths.map((path) => path.at(-1)!))) {
      if (passed.has(mouth) || this.#shore.has(mouth) || !this.#net.has(mouth)) continue;
      const way = wayToWater(
        mouth,
        (v) => this.#shore.has(v),
        // Not back along its own course.
        (v) => (this.#net.get(v) ?? []).filter((n) => !this.edges.has(edgeBetween(v, n))),
        (f) => waterShare[f.row * board.cols + f.col]!,
      );
      for (const edge of way) this.edges.add(edge);
    }
  }

  /** Lays all sections of a course; the result is the number of new edges. */
  lay(course: Course): number {
    const before = this.edges.size;
    for (const section of this.#sections(course)) {
      const minimum = section.start.type === 'free' ? MIN_LENGTH * 0.6 : 0.8;
      if (lineLength(section.points) < minimum * HEX_MM) continue;
      const reached = this.#route(course, section);
      if (section.end.type !== 'water') continue;
      this.mouths.expected++;
      if (reached) this.mouths.reached++;
      else this.mouths.missed.push(course.name);
    }
    this.#laid.add(course);
    return this.edges.size - before;
  }

  /** Splits the course at water fields and at the plan edge. */
  #sections(course: Course): Section[] {
    const { board, terrain, nearWater } = this.#input;
    const sections: Section[] = [];
    let points: Point[] = [];
    let start: End = this.#endAt(course, course.points[0]!, false);
    for (const [i, p] of course.points.entries()) {
      const field = indexAt(board, p);
      const outside: End['type'] | null =
        field < 0 ? 'border' : isWater(terrain[field]!) ? 'water' : null;
      if (outside === null) {
        points.push(p);
        if (i < course.points.length - 1) continue;
      }
      // In the data, some courses end just short of the body of water they flow into.
      const end: End = outside
        ? { type: outside }
        : this.#endAt(course, p, nearWater(p, MOUTH_GAP * HEX_MM));
      if (points.length > 1) sections.push({ points, start, end });
      points = [];
      if (outside) start = { type: outside };
    }
    return sections;
  }

  #endAt(course: Course, p: Point, atWater: boolean): End {
    let best: Course | null = null;
    let least = 0.5 * HEX_MM;
    for (const other of this.#laid) {
      if (other === course) continue;
      const d = distanceToLine(p, other.points);
      if (d < least) [best, least] = [other, d];
    }
    if (best) return { type: 'joins', course: best };
    // A pond that does not occur on the plan is not a mouth.
    return atWater && this.#targets({ type: 'water' }, p).size > 0
      ? { type: 'water' }
      : { type: 'free' };
  }

  #targets(end: End, p: Point): Map<VertexKey, number> {
    const reach = end.type === 'free' ? 1.2 : 2.6;
    const targets = new Map<VertexKey, number>();
    for (const vertex of this.#net.keys()) {
      const d = distance(vertexPoint(vertex), p) / HEX_MM;
      if (d > reach) continue;
      const fits =
        end.type === 'free'
          ? !this.#used.has(vertex) && !this.#shore.has(vertex)
          : end.type === 'border'
            ? this.#border.has(vertex) && !this.#used.has(vertex)
            : end.type === 'water'
              ? this.#shore.has(vertex)
              : this.#used.get(vertex) === end.course;
      if (fits) targets.set(vertex, 0.3 * d + 1.2 * d * d);
    }
    return targets;
  }

  /** Result: does the laid section end on water? */
  #route(course: Course, section: Section): boolean {
    const { board, country } = this.#input;
    const { points } = section;
    const from = this.#targets(section.start, points[0]!);
    let to = this.#targets(section.end, points.at(-1)!);
    if (to.size === 0 && section.end.type !== 'free') {
      to = this.#targets({ type: 'free' }, points.at(-1)!);
    }
    if (from.size === 0 || to.size === 0) return false;

    const away = new Map<EdgeKey, number>();
    const deviation = (a: VertexKey, b: VertexKey): number => {
      const edge = edgeBetween(a, b);
      let d = away.get(edge);
      if (d === undefined) {
        d = distanceToLine(edgeMidpoint(edge), points) / HEX_MM;
        away.set(edge, d);
      }
      return d;
    };
    const alongBorder = (a: VertexKey, b: VertexKey): boolean => {
      const shared = new Set(
        vertexFields(a)
          .filter((f) => vertexFields(b).some((g) => g.col === f.col && g.row === f.row))
          .map((f) => country[f.row * board.cols + f.col] ?? null),
      );
      return shared.size === 2 && !shared.has(null);
    };
    const path = shortestPath(
      'start',
      (v) => v === 'end',
      (v) => {
        if (v === 'start') return from.keys();
        const next = (this.#net.get(v) ?? []).filter(
          (n) => !this.#used.has(n) || this.#open.has(n) || to.has(n),
        );
        return to.has(v) ? [...next, 'end'] : next;
      },
      (a, b) => {
        if (a === 'start') return 1e-6 + from.get(b)!;
        if (b === 'end') return 1e-6 + to.get(a)!;
        const d = deviation(a, b);
        let cost = 0.12 + 3 * d * d + (d > 1 ? 4 : 0);
        if (d < 0.6 && alongBorder(a, b)) cost *= 0.6;
        // Touch the bank only at the end, otherwise the river looks interrupted.
        if (this.#shore.has(b) && !to.has(b)) cost += 0.8;
        if (this.#open.has(b)) cost *= 0.5;
        return cost;
      },
    )?.slice(1, -1);
    if (!path || path.length < 3) return false;

    const steps = path.slice(1).map((v, i) => [path[i]!, v] as const);
    const average = steps.reduce((s, [a, b]) => s + deviation(a, b), 0) / steps.length;
    if (average > MAX_DEVIATION) return false;
    for (const [a, b] of steps) this.edges.add(edgeBetween(a, b));
    for (const v of path) {
      this.#open.delete(v);
      if (!this.#used.has(v)) this.#used.set(v, course);
    }
    for (const [v, end] of [
      [path[0]!, section.start],
      [path.at(-1)!, section.end],
    ] as const) {
      if (end.type === 'free') this.#open.add(v);
    }
    return this.#shore.has(path.at(-1)!);
  }
}
