import {
  distanceToSegment,
  fieldCenter,
  fieldDistance,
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
