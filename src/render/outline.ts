import {
  edgeVertices,
  fieldVertices,
  neighbors,
  type EdgeKey,
  type VertexKey,
} from '../core/hex.ts';
import { allFields, terrainAt, type Plan, type Terrain } from '../core/plan.ts';

/** Umriss eines Geländes als geschlossene Eckenfolgen im Uhrzeigersinn. */
export function outline(plan: Plan, inside: (t: Terrain) => boolean): VertexKey[][] {
  const next = new Map<VertexKey, VertexKey>();
  for (const { col, row } of allFields(plan)) {
    if (!inside(terrainAt(plan, col, row)!)) continue;
    const v = fieldVertices(col, row);
    neighbors(col, row).forEach((n, d) => {
      const t = terrainAt(plan, n.col, n.row);
      if (t === undefined || !inside(t)) next.set(v[d]!, v[(d + 1) % 6]!);
    });
  }
  const loops: VertexKey[][] = [];
  while (next.size > 0) {
    const [start] = next.keys();
    const loop: VertexKey[] = [];
    for (let v = start!; next.has(v); ) {
      loop.push(v);
      const to = next.get(v)!;
      next.delete(v);
      v = to;
    }
    loops.push(loop);
  }
  return loops;
}

/** Zerlegt Kanten in Linienzüge zwischen Enden und Verzweigungen. */
export function chains(edges: Iterable<EdgeKey>): VertexKey[][] {
  const links = new Map<VertexKey, Set<VertexKey>>();
  const link = (a: VertexKey, b: VertexKey) => {
    const set = links.get(a);
    if (set) set.add(b);
    else links.set(a, new Set([b]));
  };
  for (const edge of edges) {
    const [a, b] = edgeVertices(edge);
    link(a, b);
    link(b, a);
  }
  const degree = new Map([...links].map(([v, set]) => [v, set.size]));
  const result: VertexKey[][] = [];
  const walk = (start: VertexKey) => {
    for (let to = first(links, start); to !== undefined; to = first(links, start)) {
      const chain = [start];
      let v = start;
      let next: VertexKey | undefined = to;
      while (next !== undefined) {
        links.get(v)!.delete(next);
        links.get(next)!.delete(v);
        chain.push(next);
        v = next;
        next = degree.get(v) === 2 && v !== start ? first(links, v) : undefined;
      }
      result.push(chain);
    }
  };
  for (const [v, n] of degree) if (n !== 2) walk(v);
  for (const v of degree.keys()) walk(v);
  return result;
}

const first = (links: Map<VertexKey, Set<VertexKey>>, v: VertexKey): VertexKey | undefined =>
  links.get(v)?.values().next().value;
