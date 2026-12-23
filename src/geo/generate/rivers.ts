/** Flussläufe auf das Kantennetz legen: möglichst nah am echten Verlauf, ohne sich zu kreuzen. */
import {
  distance,
  edgeBetween,
  edgeMidpoint,
  edgeNet,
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
import { distanceToLine, lineLength, type Course } from './courses.ts';

/** Flusskanten je Landfeld bei normaler Flussdichte. */
const EDGES_PER_FIELD = 0.36;
/** Kürzeste Flussstrecke im Plan, in Feldern. */
const MIN_LENGTH = 3.5;
/** Weiter als so viele Felder darf ein Lauf im Mittel nicht vom echten Fluss abweichen. */
const MAX_DEVIATION = 0.75;
/** So viele Felder vor einem Gewässer darf ein Lauf enden und trotzdem als Zufluss gelten. */
const MOUTH_GAP = 1.2;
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
  /** Mündungen, die laut Daten im Ausschnitt am Wasser liegen, und wie viele davon es am Plan tun. */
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
  density: number;
  /** Land je Feld; Flüsse folgen bevorzugt der Grenze, wo sie es in Wirklichkeit tun. */
  country: readonly (string | null)[];
  /** Liegt laut Daten höchstens `reach` Millimeter entfernt ein Meer oder See? */
  nearWater: (p: Point, reach: number) => boolean;
}

export function layRivers(input: RiverInput): RiverResult {
  const { board, terrain, courses, density } = input;
  const result: RiverResult = {
    edges: new Set(),
    names: [],
    mouths: { expected: 0, reached: 0, missed: [] },
  };
  if (density <= 0) return result;

  const landFields = terrain.filter((t) => !isWater(t)).length;
  let budget = landFields * EDGES_PER_FIELD * density;
  const router = new Router(input);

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
  const tried = new Set<Course>();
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
  result.edges = router.edges;
  result.mouths = router.mouths;
  return result;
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
