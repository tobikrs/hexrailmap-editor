import {
  distanceToSegment,
  fieldCenter,
  fieldDistance,
  fieldEdge,
  fieldKey,
  HEX_MM,
  neighbors,
  parseField,
  shortestPath,
  type FieldKey,
} from './hex.ts';
import { canBuildOn, isWater, terrainAt, terrainOf, type Ferry, type Plan } from './plan.ts';

const around = (field: FieldKey) => {
  const { col, row } = parseField(field);
  return neighbors(col, row);
};

/** Feld, an dem eine Fähre anlegen kann: Land mit mindestens einem Wasserfeld daneben. */
export const isShore = (plan: Plan, field: FieldKey): boolean =>
  canBuildOn(terrainOf(plan, field)) &&
  around(field).some((n) => isWater(terrainAt(plan, n.col, n.row)));

/** Kürzester Weg über Wasser, möglichst nah an der Geraden. `null` ohne Verbindung. */
export function findFerryPath(plan: Plan, from: FieldKey, to: FieldKey): FieldKey[] | null {
  if (from === to || !isShore(plan, from) || !isShore(plan, to)) return null;
  const center = (key: FieldKey) => {
    const { col, row } = parseField(key);
    return fieldCenter(col, row);
  };
  const start = center(from);
  const end = center(to);
  const path = shortestPath(
    from,
    (field) => field === to,
    (field) =>
      around(field)
        .filter((n) => isWater(terrainAt(plan, n.col, n.row)))
        .map((n) => fieldKey(n.col, n.row))
        .concat(field !== from && touches(field, to) ? [to] : []),
    (_, field) =>
      field === to ? 1 : 1 + 0.02 * (distanceToSegment(center(field), start, end) / HEX_MM),
  );
  return path && path.slice(1, -1);
}

const touches = (a: FieldKey, b: FieldKey): boolean =>
  fieldDistance(parseField(a), parseField(b)) === 1;

/** Ist der gespeicherte Weg noch durchgehend befahrbar? */
export function isFerryIntact(plan: Plan, ferry: Ferry): boolean {
  if (ferry.path.length === 0) return false;
  const stops = [ferry.from, ...ferry.path, ferry.to];
  return (
    canBuildOn(terrainOf(plan, ferry.from)) &&
    canBuildOn(terrainOf(plan, ferry.to)) &&
    ferry.path.every((f) => isWater(terrainOf(plan, f))) &&
    stops.every((f, i) => i === 0 || touches(stops[i - 1]!, f))
  );
}

/** Führt unterbrochene Fähren neu; ohne Verbindung bleibt der Weg leer (fehlerhaft). */
export function repairFerries(plan: Plan): Plan {
  let changed = false;
  const ferries = plan.ferries.map((ferry) => {
    if (isFerryIntact(plan, ferry)) return ferry;
    const path = findFerryPath(plan, ferry.from, ferry.to) ?? [];
    if (path.length === 0 && ferry.path.length === 0) return ferry;
    changed = true;
    return { ...ferry, path };
  });
  return changed ? { ...plan, ferries } : plan;
}

export const brokenFerries = (plan: Plan): Ferry[] =>
  plan.ferries.filter((f) => f.path.length === 0);

/** Zusammenhängendes Land und was davon durch Fähren verbunden ist. */
export interface LandAreas {
  /** Landmassen als Listen von Feldindizes (`row * cols + col`): Flachland und Hügel. */
  masses: number[][];
  /** Je Landmasse ihr Verbund. Gleiche Zahl heißt: über Fähren erreichbar. */
  joined: number[];
}

/**
 * Meer und See sind nicht bebaubar, eine Grenze lässt sich nicht überbauen; dazwischen verbinden
 * nur intakte Fähren.
 */
export function landAreas(plan: Plan): LandAreas {
  const { cols, rows } = plan;
  const of = new Int32Array(cols * rows).fill(-1);
  const masses: number[][] = [];
  for (let start = 0; start < of.length; start++) {
    if (of[start] !== -1 || !canBuildOn(plan.terrain[start])) continue;
    const mass = [start];
    of[start] = masses.length;
    for (const field of mass) {
      const [col, row] = [field % cols, Math.floor(field / cols)];
      neighbors(col, row).forEach((n, direction) => {
        if (!canBuildOn(terrainAt(plan, n.col, n.row))) return;
        if (plan.borders.has(fieldEdge(col, row, direction))) return;
        const next = n.row * cols + n.col;
        if (of[next] !== -1) return;
        of[next] = masses.length;
        mass.push(next);
      });
    }
    masses.push(mass);
  }
  const joined = masses.map((_, i) => i);
  const massAt = (key: FieldKey) => {
    const { col, row } = parseField(key);
    return of[row * cols + col]!;
  };
  for (const ferry of plan.ferries) {
    if (!isFerryIntact(plan, ferry)) continue;
    const [keep, drop] = [joined[massAt(ferry.from)]!, joined[massAt(ferry.to)]!];
    if (keep !== drop) joined.forEach((g, i) => g === drop && (joined[i] = keep));
  }
  return { masses, joined };
}
