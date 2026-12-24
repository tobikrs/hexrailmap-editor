/**
 * Rivers zoomed in close, below 9 km per field: what counts is the network, not the single name. In a city a
 * river often changes its name (Trave, Stadttrave, Kanal-Trave; Elbe, Köhlbrand, Süderelbe), and each piece
 * on its own would be too short.
 *
 * 1. Gaps: if a river breaks off in the data and continues close by under the same name, the gap is closed.
 *    If it ends just short of water, it reaches up to there.
 * 2. Water areas: if a river breaks off although there is water next to it that leads to another river, it
 *    follows this water. This closes the ring around the old town of Lübeck.
 * 3. Connections: short rivers and canals stay if they connect two rivers or bodies of water. If they lead
 *    into the void, they are dropped.
 * 4. Rings around a single field lose their less important arc.
 * 5. Stubs: very short ends and single pieces are dropped.
 *
 * What is in `given` stays in any case: that way, at more than 100 % things are only added.
 *
 * Computation is per block with a ring of neighbouring blocks. Vertices at the window edge count as
 * connected.
 */
import { distance, edgeBetween, edgeFields, edgeVertices, fieldEdge, HEX_MM, vertexFields, vertexNeighbors, vertexPoint, type EdgeKey, type VertexKey } from '../../core/hex.ts';
import { cornersAlong } from '../generate/corners.ts';

/** Largest gap in the same river, in mm. */
const GAP = 2.5 * HEX_MM;
/** A river does not end this close before water. */
const SHORE = 1.3 * HEX_MM;
/** Shorter side ends and single pieces are dropped, in edges. */
const STUB = 4;
const PIECE = 7;
/**
 * This much water must lie next to every edge of a way across water areas, and this long it may be, in edges.
 */
const WET = 0.035;
const DETOUR = 12;
/** This far a search is made for whether two ends are already connected, in edges. */
const LINKED = 14;

export interface Course {
  name: string;
  /** Long enough to stand on its own. */
  main: boolean;
  edges: readonly EdgeKey[];
}
type Field = { col: number; row: number };

class Graph {
  /** At most three edges per vertex. */
  readonly at = new Map<VertexKey, EdgeKey[]>();
  add(edge: EdgeKey): void {
    for (const v of edgeVertices(edge)) {
      const edges = this.at.get(v);
      if (!edges) this.at.set(v, [edge]);
      else if (!edges.includes(edge)) edges.push(edge);
    }
  }
  remove(edge: EdgeKey): void {
    for (const v of edgeVertices(edge)) {
      const left = (this.at.get(v) ?? []).filter((e) => e !== edge);
      if (left.length) this.at.set(v, left);
      else this.at.delete(v);
    }
  }
  degree = (v: VertexKey): number => this.at.get(v)?.length ?? 0;
  next = (v: VertexKey): VertexKey[] => (this.at.get(v) ?? []).map((e) => other(e, v));
}
const other = (edge: EdgeKey, v: VertexKey): VertexKey => {
  const [a, b] = edgeVertices(edge);
  return a === v ? b : a;
};

/** All vertices up to `steps` edges away. */
function stepsFrom(start: VertexKey, steps: number): VertexKey[] {
  const seen = new Set([start]);
  let front = [start];
  for (let i = 0; i < steps; i++) front = front.flatMap(vertexNeighbors).filter((v) => !seen.has(v) && seen.add(v));
  return [...seen];
}

export function riverNet(courses: readonly Course[], isWet: (f: Field) => boolean, isInside: (f: Field) => boolean, shareOf: (f: Field) => number, given: ReadonlySet<EdgeKey> = new Set()): Set<EdgeKey> {
  /** Edge → belongs to a river that stands on its own. */
  const kept = new Map<EdgeKey, boolean>();
  const graph = new Graph();
  const add = (edge: EdgeKey, main: boolean) => {
    const before = kept.get(edge);
    if (before === undefined) graph.add(edge);
    if (!before) kept.set(edge, main);
  };
  for (const { edges, main } of courses) for (const e of edges) add(e, main);
  for (const e of given) add(e, true);

  const fixed = new Map<VertexKey, boolean>();
  /** On water or at the window edge: nothing ends there. */
  const isFixed = (v: VertexKey): boolean => {
    let answer = fixed.get(v);
    if (answer === undefined) fixed.set(v, (answer = vertexFields(v).some((f) => isWet(f) || !isInside(f))));
    return answer;
  };

  // 1. Gaps
  const byName = new Map<string, { graph: Graph; main: boolean }>();
  for (const { name, main, edges } of courses) {
    if (!name) continue;
    let own = byName.get(name);
    if (!own) byName.set(name, (own = { graph: new Graph(), main: false }));
    own.main ||= main;
    for (const e of edges) own.graph.add(e);
  }
  const bridges: [EdgeKey, boolean][] = [];
  const join = (a: VertexKey, b: VertexKey, main: boolean) => {
    const path = cornersAlong([vertexPoint(a), vertexPoint(b)]);
    for (let i = 1; i < path.length; i++) bridges.push([edgeBetween(path[i - 1]!, path[i]!), main]);
  };
  for (const { graph: own, main } of byName.values()) {
    const ends = [...own.at.keys()].filter((v) => own.degree(v) === 1 && graph.degree(v) === 1 && !isFixed(v)).sort();
    const corners = ends.length ? [...own.at.keys()].map((v) => ({ v, p: vertexPoint(v) })) : [];
    for (const end of ends) {
      const p = vertexPoint(end);
      let reached: ReadonlySet<VertexKey> | undefined;
      const near = corners
        .map((c) => ({ v: c.v, d: distance(p, c.p) }))
        .filter(({ v, d }) => v !== end && d <= GAP)
        .filter(({ v }) => !(reached ??= around(own, end)).has(v))
        .sort((a, b) => a.d - b.d || (a.v < b.v ? -1 : 1))[0];
      if (near) join(end, near.v, main);
      else if (main) {
        const shore = stepsFrom(end, 3).map((v) => ({ v, d: distance(p, vertexPoint(v)) })).filter(({ v, d }) => d <= SHORE && vertexFields(v).some(isWet)).sort((a, b) => a.d - b.d || (a.v < b.v ? -1 : 1))[0];
        if (shore) join(end, shore.v, main);
      }
    }
  }
  for (const [edge, main] of bridges) add(edge, main);

  // 2. Water areas
  const routes: EdgeKey[][] = [];
  for (const end of [...graph.at.keys()].filter((v) => graph.degree(v) === 1 && !isFixed(v) && kept.get(graph.at.get(v)![0]!)).sort()) {
    const route = alongWater(end);
    if (route) routes.push(route);
  }
  for (const route of routes) for (const edge of route) add(edge, true);

  // 3. Connections: take back loose ends of short courses edge by edge.
  const loose = [...graph.at.keys()].filter((v) => graph.degree(v) === 1);
  for (const v of loose) {
    let at = v;
    while (graph.degree(at) === 1 && !isFixed(at)) {
      const [edge] = graph.at.get(at)!;
      if (kept.get(edge!)) break;
      const next = other(edge!, at);
      graph.remove(edge!);
      kept.delete(edge!);
      at = next;
    }
  }

  // 4. Rings around one field
  const rings = new Map<number, Field & { corners: number }>();
  for (const v of graph.at.keys()) {
    if (graph.degree(v) < 2) continue;
    for (const { col, row } of vertexFields(v)) {
      const key = row * 2 ** 26 + col;
      const ring = rings.get(key);
      if (ring) ring.corners++;
      else rings.set(key, { col, row, corners: 1 });
    }
  }
  for (const { col, row } of [...rings.values()].filter(({ corners }) => corners === 6).sort((a, b) => a.row - b.row || a.col - b.col)) {
    const edges = [0, 1, 2, 3, 4, 5].map((d) => fieldEdge(col, row, d));
    if (!edges.every((e) => kept.has(e))) continue;
    // Arcs between the vertices where further rivers branch off.
    const start = edges.findIndex((e, i) => edgeVertices(e).some((v) => edgeVertices(edges[(i + 5) % 6]!).includes(v) && graph.degree(v) > 2));
    const arcs: EdgeKey[][] = [];
    // A ring that hangs on only one river or stands alone is dropped entirely.
    if (start < 0) arcs.push(edges);
    else for (let i = 0; i < 6; i++) {
      const e = edges[(start + i) % 6]!;
      const shared = edgeVertices(e).find((v) => edgeVertices(edges[(start + i + 5) % 6]!).includes(v))!;
      if (i === 0 || graph.degree(shared) > 2) arcs.push([e]);
      else arcs.at(-1)!.push(e);
    }
    const weight = (arc: EdgeKey[]) => arc.filter((e) => kept.get(e)).length / arc.length;
    const [least] = arcs.map((arc, i) => ({ arc, i })).filter(({ arc }) => !arc.some((e) => given.has(e))).sort((a, b) => weight(a.arc) - weight(b.arc) || b.arc.length - a.arc.length || a.i - b.i);
    for (const e of least?.arc ?? []) {
      graph.remove(e);
      kept.delete(e);
    }
  }

  // 5. Stubs
  for (const v of [...graph.at.keys()].filter((k) => graph.degree(k) === 1 && !isFixed(k)).sort()) {
    const spur: EdgeKey[] = [];
    let at = v;
    let before: EdgeKey | undefined;
    while (spur.length < PIECE) {
      const step = graph.at.get(at)?.find((e) => e !== before);
      if (!step) break;
      spur.push((before = step));
      at = other(step, at);
      if (graph.degree(at) !== 2 || isFixed(at)) break;
    }
    if (spur.length < (graph.degree(at) === 1 && !isFixed(at) ? PIECE : STUB)) {
      for (const e of spur.some((e) => given.has(e)) ? [] : spur) {
        graph.remove(e);
        kept.delete(e);
      }
    }
  }
  return new Set(kept.keys());

  /** Shortest way over edges with water next to them to another river or body of water. */
  function alongWater(end: VertexKey): EdgeKey[] | null {
    let reached: ReadonlySet<VertexKey> | undefined;
    const best = new Map<VertexKey, { cost: number; path: EdgeKey[] }>([[end, { cost: 0, path: [] }]]);
    const open = new Set([end]);
    while (open.size) {
      const at = [...open].reduce((a, b) => (best.get(b)!.cost < best.get(a)!.cost || (best.get(b)!.cost === best.get(a)!.cost && b < a) ? b : a));
      open.delete(at);
      const { cost, path } = best.get(at)!;
      if (path.length && (vertexFields(at).some(isWet) || (graph.degree(at) > 0 && !(reached ??= around(graph, end)).has(at)))) return path;
      if (path.length === DETOUR || (path.length && graph.degree(at) > 0)) continue;
      for (const next of vertexNeighbors(at)) {
        const edge = edgeBetween(at, next);
        if (kept.get(edge)) continue;
        const wet = Math.max(...edgeFields(edge).map(shareOf));
        if (wet < WET || !vertexFields(next).every(isInside)) continue;
        const total = cost + 1 + 0.15 / wet;
        if (total >= (best.get(next)?.cost ?? Infinity)) continue;
        best.set(next, { cost: total, path: [...path, edge] });
        open.add(next);
      }
    }
    return null;
  }
  /** All vertices with which this one is already connected by a short way. */
  function around(own: Graph, from: VertexKey): Set<VertexKey> {
    const seen = new Set([from]);
    let front = [from];
    for (let i = 0; i < LINKED && front.length; i++) {
      front = front.flatMap((v) => own.next(v)).filter((v) => !seen.has(v) && seen.add(v));
    }
    return seen;
  }
}
