/**
 * Flussläufe auf das Kantennetz legen. Weit draußen kommen sie nach Rang aus der Liste großer
 * Flüsse und folgen der nächsten Feldecke; nah dran sucht der Generator für die Läufe aus den
 * Kartenkacheln den Weg, der dem echten Verlauf am nächsten kommt, ohne dass sie sich kreuzen.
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

/** Flusskanten je Landfeld bei normaler Flussdichte. */
const EDGES_PER_FIELD = 0.36;
/** Kürzeste Flussstrecke im Plan, in Feldern. */
const MIN_LENGTH = 3.5;
/** Weiter als so viele Felder darf ein Lauf im Mittel nicht vom echten Fluss abweichen. */
const MAX_DEVIATION = 0.75;
/** So viele Felder vor einem Gewässer darf ein Lauf enden und trotzdem als Zufluss gelten. */
const MOUTH_GAP = 1.2;
/** So viele Kanten weit führt ein Fluss der Liste, der vor dem Meer endet, bis ans Wasser weiter: rund drei Felder. */
const MOUTH_STEPS = 6;
/** So nah (in Feldern) verläuft ein Fluss der Liste neben demselben Fluss aus den Kacheln. */
const SAME_RIVER = 0.75;
const KIND_WEIGHT = { river: 1, canal: 0.45, stream: 0.5 } as const;

/** Wo ein Flussabschnitt beginnt oder endet. */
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
  /** Namen der übernommenen Flüsse. */
  names: string[];
  /**
   * Mündungen, die laut Daten im Ausschnitt am Wasser liegen, und wie viele davon es am Plan tun.
   * Nur für Läufe aus den Kacheln.
   */
  mouths: Mouths;
}

export interface Mouths {
  expected: number;
  reached: number;
  /** Flüsse, deren Mündung nicht am Wasser liegt. */
  missed: string[];
}

export interface RiverInput {
  board: Board;
  terrain: readonly Terrain[];
  courses: readonly Course[];
  /** Große Flüsse nach Rang; `null`, wo nur `courses` gelten. */
  large: LargeRivers | null;
  /** Feststehende Kanten; dann wird nichts gewählt. */
  given?: Iterable<EdgeKey> | undefined;
  density: number;
  /** Wasseranteil je Feld laut Daten. */
  waterShare: ArrayLike<number>;
  /** Land je Feld; Flüsse folgen bevorzugt der Grenze, wo sie es in Wirklichkeit tun. */
  country: readonly (string | null)[];
  /** Liegt laut Daten höchstens `reach` Millimeter entfernt ein Meer oder See? */
  nearWater: (p: Point, reach: number) => boolean;
}

/** Rang der Flussliste zu einer Flussdichte: Halbe oder doppelte Dichte verschiebt ihn um zwei Stufen. */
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
    // Mehr, als die Liste hergibt, kommt aus den Kacheln dazu.
    budget = rank > LAST_RANK ? landFields * EDGES_PER_FIELD * (density - 1) : 0;
  }

  const candidates = courses
    .map((course) => {
      const inside = course.points.filter((p) => isLand(board, terrain, p));
      const length = (inside.length / course.points.length) * course.length;
      // Fließt der Fluss über den Rand hinaus, ist er größer, als der Ausschnitt zeigt.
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
    // Erst der Hauptfluss, dann der Nebenfluss: So findet die Mündung ihr Ziel.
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
  // Ganz weit draußen haben Flüsse in den Kacheln keine Namen, in der Liste englische.
  if (large && result.names.length === 0) result.names = router.names;
  result.edges = large ? withoutStubs(router.edges) : router.edges;
  result.mouths = router.mouths;
  return result;
}

/** Einzelne Kanten zwischen zwei Gewässern sähen wie ein Versehen aus. */
function withoutStubs(edges: ReadonlySet<EdgeKey>): Set<EdgeKey> {
  const ends = new Map<VertexKey, number>();
  for (const v of [...edges].flatMap(edgeVertices)) ends.set(v, (ends.get(v) ?? 0) + 1);
  return new Set([...edges].filter((edge) => edgeVertices(edge).some((v) => ends.get(v)! > 1)));
}

const isLand = (board: Board, terrain: readonly Terrain[], p: Point): boolean => {
  const field = indexAt(board, p);
  return field >= 0 && !isWater(terrain[field]!);
};

/** Fluss, in den dieser mündet. */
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

/** Weg von der Mündung ans nächste Wasser, höchstens `MOUTH_STEPS` Kanten, sonst leer. */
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
  /** Ecken am Wasser. */
  readonly #shore = new Set<VertexKey>();
  /** Ecken am Rand des Netzes: Dort verlässt ein Fluss den Plan. */
  readonly #border = new Set<VertexKey>();
  /** Ecken der schon gelegten Flüsse, je Lauf. */
  readonly #used = new Map<VertexKey, Course>();
  /** Offene Enden, an die ein anderer Fluss anschließen darf. */
  readonly #open = new Set<VertexKey>();
  readonly #laid = new Set<Course>();
  /** Wege der Flüsse aus der Liste, in Fließrichtung. */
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

  /** Ob an dieser Kante ein Fluss liegen darf: zwischen zwei Landfeldern des Plans. */
  carries(edge: EdgeKey): boolean {
    const [a, b] = edgeVertices(edge);
    return this.#net.get(a)?.includes(b) ?? false;
  }

  get names(): string[] {
    return [...new Set([...this.#used.values()].map((course) => course.name).filter(Boolean))];
  }

  /** Legt einen Fluss der Liste. Er folgt der nächsten Ecke und hängt deshalb nicht vom Ausschnitt ab. */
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
   * In breiten Mündungstrichtern hört die Liste auf, etwa bei der Elbe in Hamburg. Endet ein Fluss
   * kurz vor dem Wasser, geht er dorthin weiter, möglichst durch Felder, in denen der Trichter liegt.
   */
  reachWater(): void {
    const { board, waterShare } = this.#input;
    // Wo ein anderer Fluss beginnt oder durchläuft, ist keine Mündung.
    const passed = new Set(this.#paths.flatMap((path) => path.slice(0, -1)));
    for (const mouth of new Set(this.#paths.map((path) => path.at(-1)!))) {
      if (passed.has(mouth) || this.#shore.has(mouth) || !this.#net.has(mouth)) continue;
      const way = wayToWater(
        mouth,
        (v) => this.#shore.has(v),
        // Nicht den eigenen Lauf zurück.
        (v) => (this.#net.get(v) ?? []).filter((n) => !this.edges.has(edgeBetween(v, n))),
        (f) => waterShare[f.row * board.cols + f.col]!,
      );
      for (const edge of way) this.edges.add(edge);
    }
  }

  /** Legt alle Abschnitte eines Laufs; Ergebnis ist die Zahl neuer Kanten. */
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

  /** Teilt den Lauf an Wasserfeldern und am Planrand. */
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
      // Manche Läufe enden in den Daten kurz vor dem Gewässer, in das sie münden.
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
    // Ein Teich, der auf dem Plan nicht vorkommt, ist keine Mündung.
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

  /** Ergebnis: Endet der gelegte Abschnitt am Wasser? */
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
        // Ufer nur am Ende berühren, sonst sieht der Fluss unterbrochen aus.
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
