/** Fewer rivers close up: which ones stay. Hand-laid networks instead of map data. */
import { describe, expect, test } from 'vitest';
import { edgeBetween, edgeVertices, fieldCenter, fieldEdge, vertexNeighbors, vertexPoint, type EdgeKey, type VertexKey } from '../../src/core/hex.ts';
import { cornersAlong } from '../../src/geo/generate/corners.ts';
import { leastLength, RiverChoice } from '../../src/geo/live/river-choice.ts';

type Spot = readonly [col: number, row: number];
/** Rivers from field to field; equal end fields meet in the same vertex. */
function netOf(rivers: readonly (readonly [name: string, ...way: Spot[]])[]) {
  const names = new Map<EdgeKey, string[]>();
  const paths = new Map<string, EdgeKey[]>();
  for (const [name, ...way] of rivers) {
    const path = cornersAlong(way.map(([col, row]) => fieldCenter(col, row)));
    const edges = path.slice(1).map((v, i) => edgeBetween(path[i]!, v));
    paths.set(name, edges);
    for (const edge of edges) names.set(edge, [...(names.get(edge) ?? []), name]);
  }
  const ends = (name: string): VertexKey[] => paths.get(name)!.flatMap(edgeVertices);
  /** Names of the rivers of which something stays. */
  const kept = (least: number, lakeAt: (v: VertexKey) => string | null = () => null, order = [...names.keys()]) => {
    const choice = new RiverChoice(least, (edge) => names.get(edge) ?? null, lakeAt);
    const left = order.filter((edge) => choice.keeps(edge));
    return { edges: left, names: [...paths].filter(([, edges]) => edges.filter((e) => left.includes(e)).length > edges.length / 2).map(([name]) => name) };
  };
  return { names, paths, ends, kept };
}

describe('rivers below 100 %', () => {
  test('the minimum length falls evenly up to 100 %', () => {
    expect([0.5, 0.75, 1].map(leastLength)).toEqual([48, 24, 0]);
  });

  test('short tributaries are dropped entirely, the long river stays whole', () => {
    const { kept, paths } = netOf([['Haupt', [0, 10], [40, 10]], ['Bach', [20, 0], [20, 10]], ['Lang', [30, 10], [30, 50]]]);
    expect(kept(48).names).toEqual(['Haupt', 'Lang']);
    expect(paths.get('Haupt')!.every((edge) => kept(48).edges.includes(edge))).toBe(true);
    expect(kept(1).names).toEqual(['Haupt', 'Bach', 'Lang']);
  });

  test('if only the name changes, the river counts as one', () => {
    const { kept } = netOf([['Ober', [0, 10], [12, 10]], ['Stadt', [12, 10], [24, 10]], ['Unter', [24, 10], [36, 10]]]);
    expect(kept(48).names).toEqual(['Ober', 'Stadt', 'Unter']);
    expect(kept(90).names).toEqual([]);
  });

  test('connections stay, to a lake too; at the sea a short river still ends', () => {
    const { kept, ends } = netOf([
      ['Nord', [0, 0], [40, 0]], ['Süd', [0, 12], [40, 12]], ['Kanal', [20, 0], [20, 12]],
      ['Abfluss', [30, 12], [30, 20]],
    ]);
    expect(kept(48).names).toEqual(['Nord', 'Süd', 'Kanal']);
    const lowest = ends('Abfluss').reduce((a, b) => (vertexPoint(b).y > vertexPoint(a).y ? b : a));
    expect(kept(48, (v) => (v === lowest ? 'See' : null)).names).toEqual(['Nord', 'Süd', 'Kanal', 'Abfluss']);
    // Far below 50 % even short connections are dropped.
    expect(kept(75).names).toEqual(['Nord', 'Süd']);
  });

  test('a remaining tributary takes along the river it flows into', () => {
    const { kept } = netOf([['Haupt', [0, 10], [20, 10]], ['Neben', [10, 10], [10, 50]], ['Bach', [15, 10], [15, 18]]]);
    expect(kept(48).names).toEqual(['Haupt', 'Neben']);
    // Without the long tributary the main river would be too short.
    expect(netOf([['Haupt', [0, 10], [20, 10]], ['Neben', [10, 10], [10, 20]]]).kept(48).names).toEqual([]);
  });

  test('a ring connects nothing, neither free nor on a river or lake', () => {
    // Ring around three fields on a short stream that leads to the long river.
    const { names, kept } = netOf([['Haupt', [0, 20], [40, 20]], ['Bach', [20, 10], [20, 20]]]);
    const count = new Map<EdgeKey, number>();
    for (const [col, row] of [[19, 9], [20, 9], [20, 8]] as const) for (let d = 0; d < 6; d++) count.set(fieldEdge(col, row, d), (count.get(fieldEdge(col, row, d)) ?? 0) + 1);
    const ring = [...count].filter(([, n]) => n === 1).map(([edge]) => edge);
    for (const edge of ring) names.set(edge, [...(names.get(edge) ?? []), 'Ring']);
    const left = () => ring.filter((edge) => kept(48).edges.includes(edge));
    expect(left()).toEqual([]);
    names.forEach((_, edge) => names.get(edge)!.includes('Bach') && !ring.includes(edge) && names.delete(edge));
    expect(left()).toEqual([]);
    // Two vertices on the same lake are one spot, on two lakes they are two.
    const [a, b] = [edgeVertices(ring[0]!)[0], edgeVertices(ring[6]!)[1]];
    expect(kept(48, (v) => (v === a || v === b ? 'See' : null)).edges.filter((edge) => ring.includes(edge))).toEqual([]);
    expect(kept(48, (v) => (v === a || v === b ? v : null)).edges.filter((edge) => ring.includes(edge)).length).toBeGreaterThan(0);
  });

  test('random networks: never a new loose end, no free ring, more percent never fewer, order irrelevant', () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const spot = (): Spot => [random(26), random(26)];
    let thinned = 0;
    for (let round = 0; round < 40; round++) {
      const { names, kept } = netOf(Array.from({ length: 6 + random(8) }, (_, i) => {
        const from = spot();
        // Every third course is a ring.
        const near = (): Spot => [from[0] + random(9) - 4, from[1] + random(9) - 4];
        return i % 3 === 0 ? [`F${i}`, from, near(), near(), from] : [`F${i}`, from, i % 2 ? near() : spot()];
      }));
      const degree = (edges: ReadonlySet<EdgeKey>, v: VertexKey) => vertexNeighbors(v).filter((n) => edges.has(edgeBetween(v, n))).length;
      const full = new Set(names.keys());
      let before = full;
      for (const least of [5, 12, 24, 48, 60, 72, 90]) {
        const { edges } = kept(least);
        const left = new Set(edges);
        expect(edges.filter((edge) => !before.has(edge))).toEqual([]);
        expect(new Set(kept(least, undefined, [...full].reverse()).edges)).toEqual(left);
        for (const v of new Set(edges.flatMap(edgeVertices))) if (degree(left, v) === 1) expect(degree(full, v)).toBe(1);
        // Every connected piece contains a whole remaining course, so it is long enough.
        const seen = new Set<VertexKey>();
        for (const start of edges.flatMap(edgeVertices)) {
          if (seen.has(start)) continue;
          const piece = new Set([start]);
          for (const v of piece) for (const n of vertexNeighbors(v)) if (left.has(edgeBetween(v, n))) piece.add(n);
          for (const v of piece) seen.add(v);
          expect([...piece].reduce((sum, v) => sum + degree(left, v), 0) / 2).toBeGreaterThanOrEqual(least);
        }
        before = left;
      }
      if (before.size < full.size) thinned++;
    }
    expect(thinned).toBeGreaterThan(30);
  });

  test('a higher minimum length never adds an edge', () => {
    const { kept } = netOf([
      ['A', [0, 0], [40, 0]], ['B', [5, 14], [5, 0]], ['C', [5, 8], [25, 8]], ['D', [25, 0], [25, 20]], ['E', [15, 8], [15, 22]], ['F', [25, 20], [33, 26]],
    ]);
    let before = kept(1).edges;
    for (let least = 2; least <= 96; least++) {
      const { edges } = kept(least);
      expect(edges.filter((edge) => !before.includes(edge))).toEqual([]);
      before = edges;
    }
  });
});
