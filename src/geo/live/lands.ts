/**
 * Länderflächen der ganzen Welt (Natural Earth, Paket `world-atlas`) in Weltkoordinaten. Sie sagen
 * genau, was über Land zusammenhängt: Flächen mit gemeinsamer Grenze gehören zur selben Landmasse.
 */
import type { Topology } from 'topojson-specification';
import { lonLatToWorld } from '../mercator.ts';

export interface Area {
  /** Ringe als x, y, x, y … in Weltkoordinaten; jenseits der Datumsgrenze auch unter 0 oder über 1. */
  rings: Float64Array[];
  left: number;
  right: number;
  top: number;
  bottom: number;
  country: number;
  /** Landmasse: alles, was über gemeinsame Grenzen zusammenhängt. */
  mass: number;
  /** Fläche in Weltkoordinaten. */
  size: number;
}

export interface Lands {
  areas: Area[];
  countries: { name: string; size: number; areas: number[] }[];
  masses: { size: number; areas: number[] }[];
  /** Ob zwei Flächen dieselbe sind oder eine Grenze teilen. */
  joined(a: number, b: number): boolean;
}

type Geometry = { type: string; arcs?: unknown; properties?: { name?: string } };

export function readLands(atlas: Topology): Lands {
  const { scale, translate } = atlas.transform!;
  const arcs = atlas.arcs.map((arc) => {
    const points = new Float64Array(arc.length * 2);
    let [x, y] = [0, 0];
    arc.forEach((p, i) => {
      x += p[0]!;
      y += p[1]!;
      const world = lonLatToWorld(x * scale[0]! + translate[0]!, y * scale[1]! + translate[1]!);
      points[2 * i] = world.x;
      points[2 * i + 1] = world.y;
    });
    return points;
  });
  const ringOf = (refs: readonly number[]): Float64Array => {
    const numbers: number[] = [];
    for (const ref of refs) {
      const arc = arcs[ref < 0 ? ~ref : ref]!;
      const n = arc.length / 2;
      for (let i = numbers.length ? 1 : 0; i < n; i++) {
        const k = ref < 0 ? n - 1 - i : i;
        numbers.push(arc[2 * k]!, arc[2 * k + 1]!);
      }
    }
    // Über die Datumsgrenze geht es weiter statt zurück ans andere Ende der Welt.
    for (let i = 2; i < numbers.length; i += 2) numbers[i]! -= Math.round(numbers[i]! - numbers[i - 2]!);
    // Die Antarktis reicht einmal rundherum; unter ihr schließt der Kartenrand.
    const [first, last] = [numbers[0]!, numbers.at(-2)!];
    if (Math.abs(last - first) > 0.5) numbers.push(last, 1.1, first, 1.1);
    return Float64Array.from(numbers);
  };

  const areas: Area[] = [];
  const countries: Lands['countries'] = [];
  const users = new Map<number, Set<number>>();
  const { geometries } = atlas.objects['countries'] as unknown as { geometries: Geometry[] };
  for (const g of geometries) {
    const polygons = (g.type === 'Polygon' ? [g.arcs] : g.type === 'MultiPolygon' ? g.arcs : []) as number[][][];
    const country = countries.push({ name: g.properties?.name ?? '', size: 0, areas: [] }) - 1;
    for (const refs of polygons) {
      const rings = refs.map(ringOf);
      const outer = rings[0]!;
      const area: Area = { rings, left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity, country, mass: -1, size: 0 };
      for (let i = 0; i < outer.length; i += 2) {
        area.left = Math.min(area.left, outer[i]!);
        area.right = Math.max(area.right, outer[i]!);
        area.top = Math.min(area.top, outer[i + 1]!);
        area.bottom = Math.max(area.bottom, outer[i + 1]!);
      }
      area.size = rings.reduce((sum, ring, i) => sum + (i ? -1 : 1) * ringSize(ring), 0);
      const id = areas.push(area) - 1;
      countries[country]!.areas.push(id);
      countries[country]!.size += area.size;
      for (const ref of refs.flat()) {
        const arc = ref < 0 ? ~ref : ref;
        const set = users.get(arc);
        if (set) set.add(id);
        else users.set(arc, new Set([id]));
      }
    }
  }

  const beside = areas.map(() => new Set<number>());
  const link = (a: number, b: number) => {
    if (a === b) return;
    beside[a]!.add(b);
    beside[b]!.add(a);
  };
  for (const set of users.values()) for (const a of set) for (const b of set) link(a, b);
  const masses: Lands['masses'] = [];
  areas.forEach((start, i) => {
    if (start.mass >= 0) return;
    const mass = masses.push({ size: 0, areas: [i] }) - 1;
    start.mass = mass;
    for (const id of masses[mass]!.areas) {
      masses[mass]!.size += areas[id]!.size;
      for (const other of beside[id]!) {
        if (areas[other]!.mass >= 0) continue;
        areas[other]!.mass = mass;
        masses[mass]!.areas.push(other);
      }
    }
  });
  return { areas, countries, masses, joined: (a, b) => a === b || beside[a]!.has(b) };
}

/** Landmasse an einer Stelle; -1 im Meer und an Küsten, die Natural Earth gröber zeichnet. */
export function massAt({ areas }: Lands, x: number, y: number): number {
  for (const a of areas) {
    for (const px of [x - 1, x, x + 1]) {
      if (px < a.left || px > a.right || y < a.top || y > a.bottom) continue;
      let inside = false;
      for (const r of a.rings) {
        for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
          const [ay, by] = [r[i + 1]!, r[j + 1]!];
          if (ay > y !== by > y && px < r[i]! + ((y - ay) / (by - ay)) * (r[j]! - r[i]!)) inside = !inside;
        }
      }
      if (inside) return a.mass;
    }
  }
  return -1;
}

function ringSize(ring: Float64Array): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length;
    sum += ring[i]! * ring[j + 1]! - ring[j]! * ring[i + 1]!;
  }
  return Math.abs(sum) / 2;
}
