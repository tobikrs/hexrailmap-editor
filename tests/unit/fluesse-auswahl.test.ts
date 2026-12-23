/** Weniger Flüsse nah dran: welche bleiben. Von Hand gelegte Netze statt Kartendaten. */
import { describe, expect, test } from 'vitest';
import { edgeBetween, edgeVertices, fieldCenter, vertexPoint, type EdgeKey, type VertexKey } from '../../src/core/hex.ts';
import { cornersAlong } from '../../src/geo/generate/corners.ts';
import { leastLength, RiverChoice } from '../../src/geo/live/river-choice.ts';

type Spot = readonly [col: number, row: number];
/** Flüsse von Feld zu Feld; gleiche Endfelder treffen sich in derselben Ecke. */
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
  /** Namen der Flüsse, von denen etwas bleibt. */
  const kept = (least: number, isHeld: (v: VertexKey) => boolean = () => false) => {
    const choice = new RiverChoice(least, (edge) => names.get(edge) ?? null, isHeld);
    const left = [...names.keys()].filter((edge) => choice.keeps(edge));
    return { edges: left, names: [...paths].filter(([, edges]) => edges.filter((e) => left.includes(e)).length > edges.length / 2).map(([name]) => name) };
  };
  return { names, paths, ends, kept };
}

describe('Flüsse unter 100 %', () => {
  test('die Mindestlänge fällt gleichmäßig bis 100 %', () => {
    expect([0.5, 0.75, 1].map(leastLength)).toEqual([48, 24, 0]);
  });

  test('kurze Nebenflüsse entfallen ganz, der lange Fluss bleibt ganz', () => {
    const { kept, paths } = netOf([['Haupt', [0, 10], [40, 10]], ['Bach', [20, 0], [20, 10]], ['Lang', [30, 10], [30, 50]]]);
    expect(kept(48).names).toEqual(['Haupt', 'Lang']);
    expect(paths.get('Haupt')!.every((edge) => kept(48).edges.includes(edge))).toBe(true);
    expect(kept(1).names).toEqual(['Haupt', 'Bach', 'Lang']);
  });

  test('wechselt nur der Name, zählt der Fluss als einer', () => {
    const { kept } = netOf([['Ober', [0, 10], [12, 10]], ['Stadt', [12, 10], [24, 10]], ['Unter', [24, 10], [36, 10]]]);
    expect(kept(48).names).toEqual(['Ober', 'Stadt', 'Unter']);
    expect(kept(90).names).toEqual([]);
  });

  test('Verbindungen bleiben, auch zu einem See; am Meer endet ein kurzer Fluss trotzdem', () => {
    const { kept, ends } = netOf([
      ['Nord', [0, 0], [40, 0]], ['Süd', [0, 12], [40, 12]], ['Kanal', [20, 0], [20, 12]],
      ['Abfluss', [30, 12], [30, 20]],
    ]);
    expect(kept(48).names).toEqual(['Nord', 'Süd', 'Kanal']);
    const lowest = ends('Abfluss').reduce((a, b) => (vertexPoint(b).y > vertexPoint(a).y ? b : a));
    expect(kept(48, (v) => v === lowest).names).toEqual(['Nord', 'Süd', 'Kanal', 'Abfluss']);
    // Weit unter 50 % entfallen auch kurze Verbindungen.
    expect(kept(75).names).toEqual(['Nord', 'Süd']);
  });

  test('eine höhere Mindestlänge bringt nie eine Kante dazu', () => {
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
