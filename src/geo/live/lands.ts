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
  /** `id`: ISO-Ziffern oder der Name, wenn das Gebiet keinen Code hat. Zwei Gebiete können ihn teilen. */
  countries: { id: string; name: string; size: number; areas: number[] }[];
  masses: { size: number; areas: number[] }[];
  /** Ob zwei Flächen dieselbe sind oder eine Grenze teilen. */
  joined(a: number, b: number): boolean;
}

type Geometry = { type: string; id?: string | number; arcs?: unknown; properties?: { name?: string } };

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
    const name = g.properties?.name ?? '';
    const id = g.id === undefined ? name : String(g.id).padStart(3, '0');
    const country = countries.push({ id, name, size: 0, areas: [] }) - 1;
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

/** Die Fläche, die einer Stelle am nächsten liegt, auch über die Datumsgrenze hinweg. */
export function nearestArea({ areas }: Lands, x: number, y: number): Area {
  /** Quadrat des Abstands zum umschließenden Rechteck, höchstens so groß wie der wirkliche. */
  const least = (a: Area): number => {
    const px = x - Math.round(x - (a.left + a.right) / 2);
    return Math.max(a.left - px, px - a.right, 0) ** 2 + Math.max(a.top - y, y - a.bottom, 0) ** 2;
  };
  let nearest = areas[0]!;
  let best = Infinity;
  for (const a of areas) {
    const d = least(a);
    if (d < best) [nearest, best] = [a, d];
  }
  best = distanceTo(nearest, x, y);
  for (const a of areas) {
    if (least(a) >= best) continue;
    const d = distanceTo(a, x, y);
    if (d < best) [nearest, best] = [a, d];
  }
  return nearest;
}

/** Quadrat des Abstands zum Umriss einer Fläche. */
function distanceTo({ rings, left, right }: Area, x: number, y: number): number {
  const px = x - Math.round(x - (left + right) / 2);
  let best = Infinity;
  for (const r of rings) {
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const [ax, ay] = [r[j]!, r[j + 1]!];
      const [dx, dy] = [r[i]! - ax, r[i + 1]! - ay];
      const length = dx * dx + dy * dy;
      const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (y - ay) * dy) / length));
      const d = (ax + t * dx - px) ** 2 + (ay + t * dy - y) ** 2;
      if (d < best) best = d;
    }
  }
  return best;
}

/** Messpunkte in gleichen Abständen: der erste liegt einen halben Schritt neben `left` und `top`. */
export interface Samples {
  left: number;
  top: number;
  /** Abstand nebeneinander und untereinander in Weltkoordinaten. */
  dx: number;
  dy: number;
  width: number;
  height: number;
}

/** Ruft `paint` für jede Strecke von Messpunkten in der Fläche auf, das Ende zählt nicht mit (Gerade-ungerade-Regel). */
export function fillArea(
  rings: readonly Float64Array[],
  { left, top, dx, dy, width, height }: Samples,
  paint: (from: number, to: number) => void,
): void {
  const rows = new Map<number, number[]>();
  for (const ring of rings) {
    const n = ring.length;
    let [px, py] = [ring[n - 2]!, (ring[n - 1]! - top) / dy - 0.5];
    for (let i = 0; i < n; i += 2) {
      const [x, y] = [ring[i]!, (ring[i + 1]! - top) / dy - 0.5];
      if (y !== py) {
        const [x1, y1, x2, y2] = y > py ? [px, py, x, y] : [x, y, px, py];
        const to = Math.min(height - 1, Math.ceil(y2) - 1);
        for (let r = Math.max(0, Math.ceil(y1)); r <= to; r++) {
          const cross = (x1 + ((r - y1) / (y2 - y1)) * (x2 - x1) - left) / dx - 0.5;
          const list = rows.get(r);
          if (list) list.push(cross);
          else rows.set(r, [cross]);
        }
      }
      [px, py] = [x, y];
    }
  }
  for (const [r, list] of rows) {
    list.sort((a, b) => a - b);
    for (let i = 0; i + 1 < list.length; i += 2) {
      const from = Math.max(0, Math.ceil(list[i]!));
      const to = Math.min(width, Math.ceil(list[i + 1]!));
      if (from < to) paint(r * width + from, r * width + to);
    }
  }
}

function ringSize(ring: Float64Array): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length;
    sum += ring[i]! * ring[j + 1]! - ring[j]! * ring[i + 1]!;
  }
  return Math.abs(sum) / 2;
}
