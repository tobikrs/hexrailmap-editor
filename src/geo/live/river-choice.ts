/**
 * Fewer rivers, below 9 km per field: whole rivers drop out of the network at 100 %, the shortest first. A
 * quota per plan would jump when panning, here only the river itself decides.
 *
 * 1. A course is as long as everything that carries the same name and is connected. Where a name ends and
 *    another starts there, the course continues: Elbe, Norderelbe and Süderelbe are one.
 * 2. Courses of the minimum length and more stay whole, as does every course at which a remaining one ends.
 *    Otherwise the tributary would stay without the main river it flows into.
 * 3. Shorter ones stay only on a way that connects two different spots: vertices of remaining courses, or
 *    lakes. The way passes through every vertex at most once, so a ring does not count, and it always stays
 *    as a whole. The sea does not hold it, otherwise exactly the smallest coastal rivers would remain.
 *
 * A higher minimum length only ever removes, it never adds an edge: if a remaining course is added, a way at
 * most breaks into shorter ones that again connect two spots.
 */
import { edgeBetween, edgeVertices, vertexNeighbors, type EdgeKey, type VertexKey } from '../../core/hex.ts';

/** Minimum length in edges just before 0 %, around 48 fields. In between it grows evenly. */
const LONGEST = 96;
/** Courses on a connection may be shorter by this much, so down to 50 % arbitrarily short. */
const LINK = 48;
/**
 * A connection may be at most this long, in edges. If this shrank with the minimum length, more percent would
 * yield less.
 */
const FARTHEST = 96;

/** Minimum length in edges for a river density between 0 and 1. */
export const leastLength = (density: number): number => Math.ceil(LONGEST * (1 - density));

/** River edge seen from one vertex. */
interface Way {
  edge: EdgeKey;
  names: readonly string[];
  to: VertexKey;
}

/** Connected course. */
interface Run {
  /** In edges, at most the minimum length. */
  length: number;
  /** `null` as long as nobody has asked. */
  isKept: boolean | null;
  /** Other courses that end at this one. */
  beside: { edge: EdgeKey; name: string }[];
}

/** Stretch of short courses without a branch, from `ends[0]` to `ends[1]`. */
interface Stretch {
  edges: EdgeKey[];
  ends: [VertexKey, VertexKey];
  /** Ends nowhere in the void and is not a ring. */
  isOpen: boolean;
}

export class RiverChoice {
  readonly #least: number;
  readonly #namesOf: (edge: EdgeKey) => readonly string[] | null;
  readonly #lakeAt: (vertex: VertexKey) => string | null;
  readonly #ways = new Map<VertexKey, readonly Way[]>();
  /** Courses by name and edge. */
  readonly #runs = new Map<string, Run>();
  readonly #anchors = new Map<VertexKey, string | null>();
  readonly #links = new Map<EdgeKey, boolean>();

  /**
   * `namesOf` gives the names of a river edge in the full network, '' without names, `null` without a river.
   * `lakeAt` names the lake at a vertex, always the same for the same spot. Both may throw while data are
   * missing.
   */
  constructor(least: number, namesOf: (edge: EdgeKey) => readonly string[] | null, lakeAt: (vertex: VertexKey) => string | null) {
    this.#least = least;
    this.#namesOf = namesOf;
    this.#lakeAt = lakeAt;
  }

  keeps(edge: EdgeKey): boolean {
    return this.#isKept(edge) || (this.#mayLink(edge) && this.#isLink(edge));
  }

  #waysAt(vertex: VertexKey): readonly Way[] {
    let ways = this.#ways.get(vertex);
    if (!ways) {
      ways = vertexNeighbors(vertex).flatMap((to): Way[] => {
        const edge = edgeBetween(vertex, to);
        const names = this.#namesOf(edge);
        return names ? [{ edge, names, to }] : [];
      });
      this.#ways.set(vertex, ways);
    }
    return ways;
  }

  // ---------- Courses ----------

  /** The course with this name on this edge. */
  #runOn(edge: EdgeKey, name: string): Run {
    const start = `${name}#${edge}`;
    const known = this.#runs.get(start);
    if (known) return known;
    const run: Run = { length: 0, isKept: null, beside: [] };
    const keys = new Set([start]);
    const edges = new Set([edge]);
    const open = edgeVertices(edge).map((vertex) => ({ name, vertex }));
    let long = edges.size >= this.#least ? run : null;
    for (const step of open) {
      if (long) break;
      const ways = this.#waysAt(step.vertex);
      const ends = (n: string) => n === '' || ways.filter((way) => way.names.includes(n)).length === 1;
      const goesOver = ends(step.name);
      for (const way of ways) {
        for (const n of way.names) {
          const key = `${n}#${way.edge}`;
          if (keys.has(key)) continue;
          if (n !== step.name && !(goesOver && ends(n))) {
            if (ends(n)) run.beside.push({ edge: way.edge, name: n });
            continue;
          }
          keys.add(key);
          edges.add(way.edge);
          open.push({ name: n, vertex: way.to });
          // Short courses are known completely right away. So a known piece belongs to a long one.
          long ??= this.#runs.get(key) ?? (edges.size >= this.#least ? run : null);
        }
      }
    }
    run.length = long ? this.#least : edges.size;
    if (long) run.isKept = true;
    for (const key of keys) this.#runs.set(key, run);
    return run;
  }

  /** Long enough, or a remaining course ends here. */
  #isKeptRun(run: Run): boolean {
    if (run.isKept !== null) return run.isKept;
    const found = new Set([run]);
    for (const next of found) {
      if (next.isKept) return (run.isKept = true);
      if (next.isKept === null) for (const { edge, name } of next.beside) found.add(this.#runOn(edge, name));
    }
    // What could not be found from here, the others will not find either.
    for (const lost of found) lost.isKept = false;
    return false;
  }

  /** Does the edge belong to a remaining course? */
  #isKept(edge: EdgeKey): boolean {
    return this.#namesOf(edge)!.some((name) => this.#isKeptRun(this.#runOn(edge, name)));
  }

  /** Short, but long enough for a connection? */
  #mayLink(edge: EdgeKey): boolean {
    return !this.#isKept(edge) && this.#namesOf(edge)!.some((name) => this.#runOn(edge, name).length >= this.#least - LINK);
  }

  // ---------- Connections ----------

  /** Remaining spot at this vertex, otherwise `null`. Vertices at the same lake are the same spot. */
  #anchorAt(vertex: VertexKey): string | null {
    let anchor = this.#anchors.get(vertex);
    if (anchor === undefined) {
      const isKept = this.#waysAt(vertex).some(({ edge }) => this.#isKept(edge));
      anchor = isKept ? vertex : this.#lakeAt(vertex);
      this.#anchors.set(vertex, anchor);
    }
    return anchor;
  }

  /** Short edges at this vertex over which a connection may run. */
  #linksAt(vertex: VertexKey): readonly Way[] {
    return this.#waysAt(vertex).filter(({ edge }) => this.#mayLink(edge));
  }

  #isLink(edge: EdgeKey): boolean {
    const known = this.#links.get(edge);
    if (known !== undefined) return known;
    const stretch = this.#stretchAt(edge);
    const way = stretch.isOpen ? this.#connect(stretch) : null;
    // Every edge on the way found therefore has one itself.
    for (const kept of way ?? []) this.#links.set(kept, true);
    if (!way) for (const lost of stretch.edges) this.#links.set(lost, false);
    return way !== null;
  }

  /** From the edge in both directions up to a remaining spot, a branch or the end. */
  #stretchAt(edge: EdgeKey): Stretch {
    const edges = [edge];
    const ends = edgeVertices(edge);
    for (const side of [0, 1] as const) {
      let from = edge;
      while (this.#anchorAt(ends[side]) === null) {
        const on = this.#linksAt(ends[side]).filter((way) => way.edge !== from);
        if (on.length > 1) break;
        // A ring leads back to the start, a stretch that is too long connects nothing anyway.
        if (on.length === 0 || on[0]!.edge === edge || edges.length >= FARTHEST) return { edges, ends, isOpen: false };
        from = on[0]!.edge;
        edges.push(from);
        ends[side] = on[0]!.to;
      }
    }
    return { edges, ends, isOpen: ends[0] !== ends[1] };
  }

  /**
   * Edges of the shortest way through the stretch between two different remaining spots, `null` without one.
   * Wanted are two ways from its ends that touch nowhere: first one, then the other, which may reroute the
   * first in doing so (shortest paths in the residual network).
   */
  #connect({ edges, ends }: Stretch): EdgeKey[] | null {
    const own = new Set(edges);
    /** Occupied steps, the next one per node. Every vertex has an entrance `<` and an exit `>`. */
    const next = new Map<string, string>();
    const before = new Map<string, string>();
    let left = FARTHEST - edges.length;
    /** By this much the second way can become shorter again if it reroutes the first. */
    let refund = 0;
    for (let round = 0; round < 2; round++) {
      const cost = new Map<string, number>();
      const cameFrom = new Map<string, string>();
      const open: string[] = [];
      const reach = (node: string, from: string, price: number) => {
        if (price > left + refund || price >= (cost.get(node) ?? Infinity)) return;
        cost.set(node, price);
        cameFrom.set(node, from);
        open.push(node);
      };
      for (const end of ends) if (before.get(`<${end}`) !== 'start') reach(`<${end}`, 'start', 0);
      let goal: string | null = null;
      for (const node of open) {
        const price = cost.get(node)!;
        const vertex = node.slice(1);
        const back = before.get(node);
        // Remaining spot, each only once.
        if (node[0] === '=') {
          if (back) reach(back, node, price);
          else if (price <= left && price < (goal === null ? Infinity : cost.get(goal)!)) goal = node;
          // The first way grows step by step, its first target is the nearest.
          if (goal && round === 0) break;
          continue;
        }
        // Backwards over an occupied step: the first way goes differently there from now on.
        if (back && back !== 'start') reach(back, node, price - (node[0] === '<' ? 1 : 0));
        if (node[0] === '<') {
          const anchor = this.#anchorAt(vertex);
          const to = anchor === null ? `>${vertex}` : `=${anchor}`;
          if (next.get(node) !== to) reach(to, node, price);
          continue;
        }
        for (const way of this.#linksAt(vertex)) {
          if (!own.has(way.edge) && next.get(node) !== `<${way.to}`) reach(`<${way.to}`, node, price + 1);
        }
      }
      if (goal === null) return null;
      refund = cost.get(goal)!;
      left -= refund;
      const steps: [string, string][] = [];
      for (let node = goal; node !== 'start'; node = cameFrom.get(node)!) steps.push([cameFrom.get(node)!, node]);
      // First release all cancelled steps, then enter the new ones.
      const undone = steps.filter(([from, to]) => next.get(to) === from);
      for (const [from, to] of undone) {
        next.delete(to);
        before.delete(from);
      }
      for (const [from, to] of steps) {
        if (undone.some(([f, t]) => f === from && t === to)) continue;
        if (from !== 'start') next.set(from, to);
        before.set(to, from);
      }
    }
    const way = [...edges];
    for (const [from, to] of next) if (from[0] === '>') way.push(edgeBetween(from.slice(1), to.slice(1)));
    return way;
  }
}
