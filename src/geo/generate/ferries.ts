/** Echte Fährlinien auf Küstenfelder abbilden: zuerst Inseln anbinden, dann lange Umwege sparen. */
import { findFerryPath } from '../../core/ferries.ts';
import { distance, HEX_MM, shortestPath, type FieldKey, type Point } from '../../core/hex.ts';
import type { Ferry, Plan } from '../../core/plan.ts';
import { fieldDistances, groupFields, indexAt, keyOf, type Board } from './board.ts';
import { resample } from './courses.ts';
import type { Coast } from './water.ts';

/** Höchstzahl der Fähren je Plan. */
export const MAX_FERRIES = 8;
/** So viele Felder Umweg über Land muss eine Fähre ohne Insel mindestens sparen. */
export const MIN_DETOUR = 12;
/** Enden, die näher beieinanderliegen (mm), gelten als verbunden. */
const JOIN = 1;
/** So nah (mm) an einer Anlegestelle gehört ein Punkt zu deren Hafen. */
const PORT_RADIUS = 0.75 * HEX_MM;

export interface FerryInput {
  board: Board;
  coast: Coast;
  /** Plan mit fertigem Gelände. */
  plan: Plan;
  /** Land, das zum Spiel gehört, also nicht im Ausland liegt. */
  buildable: (field: number) => boolean;
  lines: readonly (readonly Point[])[];
  /** Wie wichtig der wichtigste Ort auf diesen Feldern ist, 0 ohne Ort. */
  worth: (fields: readonly number[]) => number;
}

interface Landing {
  node: number;
  field: number;
  /** Aufschlag für Stellen, an denen die Linie nur vorbeiführt. */
  penalty: number;
}

export function chooseFerries(input: FerryInput): Ferry[] {
  const { board, plan, buildable, lines, worth } = input;
  const ferries: Ferry[] = [];
  if (lines.length === 0) return ferries;
  const { nodes, links } = buildNetwork(lines);
  const { of: massOf, groups } = groupFields(board, buildable);
  const landings = findLandings(input, nodes, links);

  const mainland = groups.reduce((best, g, i) => (g.length > groups[best]!.length ? i : best), 0);
  const connected = new Set([mainland]);

  /** Landmasse, in deren Hafennähe ein Punkt der Linien liegt; Linien treffen sich oft kurz vor dem Hafen. */
  const portOf = nodes.map((p) => {
    let [mass, nearest] = [-1, PORT_RADIUS];
    for (const l of landings) {
      const d = distance(nodes[l.node]!, p);
      if (d < nearest) [mass, nearest] = [massOf[l.field]!, d];
    }
    return mass;
  });
  /** Im Hafen einer fremden Landmasse endet die Fahrt: Von dort fährt eine eigene Linie weiter. */
  const sailsOn = (node: number, next: number, home: number): boolean => {
    const port = portOf[node]!;
    return port < 0 || port === home || portOf[next] === port;
  };

  /**
   * Günstigste Linie von einer Gruppe von Anlegestellen zu einer anderen; `home` ist die
   * Landmasse der ersten. Ohne `home` darf die Fahrt an fremden Häfen vorbeiführen.
   */
  const crossing = (from: Landing[], to: Landing[], home: number | null) => {
    if (from.length === 0 || to.length === 0) return null;
    const goals = new Map(to.map((l) => [String(l.node), l]));
    const starts = new Map(from.map((l) => [String(l.node), l]));
    const cost = (a: string, b: string) => {
      if (a === 'start') return 1e-6 + starts.get(b)!.penalty;
      if (b === 'end') return 1e-6 + goals.get(a)!.penalty;
      return 1e-6 + distance(nodes[Number(a)]!, nodes[Number(b)]!);
    };
    const path = shortestPath(
      'start',
      (n) => n === 'end',
      (n) => {
        if (n === 'start') return starts.keys();
        const next = [...links[Number(n)]!]
          .filter((other) => home === null || sailsOn(Number(n), other, home))
          .map(String);
        return goals.has(n) ? [...next, 'end'] : next;
      },
      cost,
    );
    if (!path) return null;
    return {
      a: starts.get(path[1]!)!.field,
      b: goals.get(path.at(-2)!)!.field,
      length: path.slice(1).reduce((sum, n, i) => sum + cost(path[i]!, n), 0) / HEX_MM,
    };
  };

  const add = (a: number, b: number): boolean => {
    const from: FieldKey = keyOf(board, a);
    const to: FieldKey = keyOf(board, b);
    const path = findFerryPath(plan, from, to);
    if (!path?.length) return false;
    ferries.push({ id: `f${ferries.length + 1}`, from, to, path });
    return true;
  };

  // Inseln: immer die lohnendste, die sich an das schon verbundene Gebiet anschließen lässt.
  const failed = new Set<number>();
  let strict = true;
  while (ferries.length < MAX_FERRIES) {
    let best: { mass: number; a: number; b: number; value: number } | null = null;
    groups.forEach((fields, mass) => {
      if (connected.has(mass) || failed.has(mass)) return;
      const value = worth(fields) + Math.min(fields.length, 10) * 0.1;
      if (worth(fields) === 0 || (best && value <= best.value)) return;
      const link = crossing(
        landings.filter((l) => massOf[l.field] === mass),
        landings
          .filter((l) => connected.has(massOf[l.field]!))
          // Lieber zum Festland als von Insel zu Insel.
          .map((l) => (massOf[l.field] === mainland ? l : { ...l, penalty: l.penalty + 3 * HEX_MM })),
        strict ? mass : null,
      );
      if (link) best = { mass, a: link.a, b: link.b, value };
    });
    if (!best && !strict) break;
    if (!best) {
      // Manche Insel ist nur an einer anderen vorbei zu erreichen.
      strict = false;
      continue;
    }
    strict = true;
    const { mass, a, b } = best as { mass: number; a: number; b: number };
    if (add(a, b)) connected.add(mass);
    else failed.add(mass);
  }

  // Abkürzungen zwischen Orten, die an Land weit auseinanderliegen.
  const landingField = new Map(landings.map((l) => [l.node, l.field]));
  const ends = landings.filter((l) => l.penalty === 0 && connected.has(massOf[l.field]!));
  for (;;) {
    if (ferries.length >= MAX_FERRIES) break;
    const existing = ferries.map((f) => ({
      from: indexOf(board, f.from),
      to: indexOf(board, f.to),
      cost: f.path.length + 1,
    }));
    let best: { a: number; b: number; saved: number } | null = null;
    for (const start of ends) {
      const byLand = fieldDistances(board, [start.field], buildable, existing);
      // Hinter einem anderen Hafen endet die Fahrt: Von dort fährt eine eigene Linie weiter.
      const home = massOf[start.field]!;
      const reach = networkDistances(start.node, nodes, links, (node, next) => {
        const stop = landingField.get(node);
        if (stop !== undefined && stop !== start.field) return false;
        return sailsOn(node, next, home);
      });
      for (const end of ends) {
        if (end.field <= start.field) continue;
        const length = (reach.get(end.node) ?? Infinity) / HEX_MM;
        const saved = byLand[end.field]! - length;
        if (saved < MIN_DETOUR || length > saved || (best && saved <= best.saved)) continue;
        if (!findFerryPath(plan, keyOf(board, start.field), keyOf(board, end.field))) continue;
        best = { a: start.field, b: end.field, saved };
      }
    }
    if (!best || !add(best.a, best.b)) break;
  }
  return ferries;
}

function indexOf(board: Board, key: FieldKey): number {
  const [col, row] = key.split(',').map(Number) as [number, number];
  return row * board.cols + col;
}

function buildNetwork(lines: readonly (readonly Point[])[]) {
  const nodes: Point[] = [];
  const links: Set<number>[] = [];
  /** Punkte in Kästchen, damit nahe Punkte schnell gefunden werden. */
  const boxes = new Map<string, number[]>();
  const box = (p: Point) => [Math.floor(p.x / JOIN), Math.floor(p.y / JOIN)] as const;
  const nodeAt = (p: Point): number => {
    const [x, y] = box(p);
    let best = -1;
    let least = JOIN;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const id of boxes.get(`${x + dx},${y + dy}`) ?? []) {
          const d = distance(nodes[id]!, p);
          if (d < least) [best, least] = [id, d];
        }
      }
    }
    if (best >= 0) return best;
    const id = nodes.push(p) - 1;
    links.push(new Set());
    const key = `${x},${y}`;
    const list = boxes.get(key);
    if (list) list.push(id);
    else boxes.set(key, [id]);
    return id;
  };
  for (const points of lines) {
    let previous = -1;
    for (const p of resample(points, 1.5)) {
      const id = nodeAt(p);
      if (previous >= 0 && previous !== id) {
        links[previous]!.add(id);
        links[id]!.add(previous);
      }
      previous = id;
    }
  }
  return { nodes, links };
}

/** Stellen, an denen eine Linie an ein Küstenfeld des Plans anlegen kann. */
function findLandings(
  { board, coast, plan, buildable }: FerryInput,
  nodes: readonly Point[],
  links: readonly Set<number>[],
): Landing[] {
  const landings: Landing[] = [];
  const isShoreField = (f: number) =>
    buildable(f) &&
    board.near[f]!.some((n) => plan.terrain[n] === 'sea' || plan.terrain[n] === 'lake');
  nodes.forEach((p, node) => {
    if (indexAt(board, p) < 0) return;
    const isEnd = links[node]!.size === 1;
    // Durchgehende Linien legen nur an, wo sie die Küste wirklich berühren; sonst fahren sie vorbei.
    const mass = coast.massAt(p, isEnd ? undefined : 1);
    if (mass < 0 && !isEnd) return;
    let field = -1;
    let nearest = 2.2 * HEX_MM;
    for (let f = 0; f < board.size; f++) {
      if (!isShoreField(f) || (mass >= 0 && coast.landOf[f] !== mass)) continue;
      const d = distance(board.center[f]!, p);
      if (d < nearest) [field, nearest] = [f, d];
    }
    if (field >= 0) landings.push({ node, field, penalty: isEnd ? 0 : 0.4 * HEX_MM });
  });
  return landings;
}

function networkDistances(
  start: number,
  nodes: readonly Point[],
  links: readonly Set<number>[],
  passes: (node: number, next: number) => boolean,
) {
  const found = new Map([[start, 0]]);
  const queue = [start];
  for (const id of queue) {
    for (const other of links[id]!) {
      if (!passes(id, other)) continue;
      const total = found.get(id)! + distance(nodes[id]!, nodes[other]!);
      if (total >= (found.get(other) ?? Infinity) - 1e-9) continue;
      found.set(other, total);
      queue.push(other);
    }
  }
  return found;
}
