import { findFerryPath, repairFerries } from './ferries.ts';
import {
  fieldKey,
  inBoard,
  neighbors,
  type EdgeKey,
  type Field,
  type FieldKey,
} from './hex.ts';
import { isDefaultDice, townNumbers, wishFor, type Dice } from './dice.ts';
import { nextNumber, numberPlaces } from './numbering.ts';
import {
  canBuildOn,
  canCarryRiver,
  diceOf,
  maxNumbers,
  numberOwners,
  numbersFor,
  PLACE_NAMES,
  placeAt,
  terrainAt,
  terrainOf,
  type Place,
  type PlaceKind,
  type Plan,
  type Terrain,
} from './plan.ts';
import { canCarryBorder, surfaceAt, withRim } from './rim.ts';

/**
 * A command: label for “Undo” and a function from the old to the new plan.
 * If it returns the same plan, nothing has changed and no step is created.
 */
export interface Command {
  label: string;
  apply(plan: Plan): Plan;
}

/** After every change, restores the rules of the plan: rivers and borders only on land, ferries, harbours. */
function settle(plan: Plan): Plan {
  let next = plan;
  const rivers = [...plan.rivers].filter((edge) => canCarryRiver(plan, edge));
  if (rivers.length !== plan.rivers.size) next = { ...next, rivers: new Set(rivers) };
  const borders = [...plan.borders].filter((edge) => canCarryBorder(plan, edge));
  if (borders.length !== plan.borders.size) next = { ...next, borders: new Set(borders) };
  next = repairFerries(next);
  return syncHarbours(next);
}

/** Harbours exist exactly at ferry ends without a place. */
function syncHarbours(plan: Plan): Plan {
  const wanted = new Set(
    plan.ferries.flatMap((f) => [f.from, f.to]).filter((field) => !placeAt(plan, field)),
  );
  const kept = plan.harbours.filter((h) => wanted.delete(h.field));
  if (wanted.size === 0 && kept.length === plan.harbours.length) return plan;
  return { ...plan, harbours: [...kept, ...[...wanted].map((field) => ({ field }))] };
}

const newId = (prefix: string, used: readonly { id: string }[]): string => {
  const highest = used.reduce((max, { id }) => Math.max(max, Number(id.slice(1)) || 0), 0);
  return `${prefix}${highest + 1}`;
};

/** Replaces the whole plan in one step (loading, new plan, generator). */
export const replacePlan = (plan: Plan, label = 'Plan ersetzen'): Command => ({
  label,
  apply: () => settle(plan),
});

export const setTitle = (title: string): Command => ({
  label: 'Titel ändern',
  apply: (plan) => (plan.title === title ? plan : { ...plan, title }),
});

export const paintTerrain = (fields: Iterable<Field>, terrain: Terrain): Command => ({
  label: 'Gelände malen',
  apply(plan) {
    const wanted = [...fields];
    let cells: Terrain[] | null = null;
    for (const { col, row } of wanted) {
      const old = terrainAt(plan, col, row);
      if (old === undefined || old === terrain) continue;
      cells ??= [...plan.terrain];
      cells[row * plan.cols + col] = terrain;
    }
    const painted = withRim(
      cells ? { ...plan, terrain: cells } : plan,
      wanted.map((field) => [field, terrain]),
    );
    return painted === plan ? plan : settle(painted);
  },
});

/** Connected fields of the same terrain, with the map rim next to them. */
export function connectedArea(plan: Plan, start: Field): Field[] {
  const terrain = surfaceAt(plan, start.col, start.row);
  if (terrain === undefined) return [];
  const seen = new Set([fieldKey(start.col, start.row)]);
  const area = [start];
  for (const field of area) {
    // It does not continue along the rim, otherwise it would connect separate areas.
    if (!inBoard(plan.cols, plan.rows, field.col, field.row)) continue;
    for (const n of neighbors(field.col, field.row)) {
      const key = fieldKey(n.col, n.row);
      if (seen.has(key) || surfaceAt(plan, n.col, n.row) !== terrain) continue;
      seen.add(key);
      area.push(n);
    }
  }
  return area;
}

export const fillTerrain = (start: Field, terrain: Terrain): Command => ({
  label: 'Fläche füllen',
  apply: (plan) => paintTerrain(connectedArea(plan, start), terrain).apply(plan),
});

/** River or border: each a set of edges. Whatever an edge cannot carry is skipped. */
const setEdges = (
  layer: 'rivers' | 'borders',
  canCarry: (plan: Plan, edge: EdgeKey) => boolean,
  label: string,
  edges: Iterable<EdgeKey>,
  present: boolean,
): Command => ({
  label,
  apply(plan) {
    const next = new Set(plan[layer]);
    let changed = false;
    for (const edge of edges) {
      if (next.has(edge) === present || (present && !canCarry(plan, edge))) continue;
      if (present) next.add(edge);
      else next.delete(edge);
      changed = true;
    }
    return changed ? { ...plan, [layer]: next } : plan;
  },
});

export const setRivers = (edges: Iterable<EdgeKey>, present: boolean): Command =>
  setEdges('rivers', canCarryRiver, present ? 'Fluss zeichnen' : 'Fluss löschen', edges, present);

export const setBorders = (edges: Iterable<EdgeKey>, present: boolean): Command =>
  setEdges('borders', canCarryBorder, present ? 'Grenze zeichnen' : 'Grenze löschen', edges, present);

/** Places a place with the next free number, provided the field is free and buildable. */
export const addPlace = (field: FieldKey, kind: PlaceKind, name = ''): Command => ({
  label: `${PLACE_NAMES[kind]} setzen`,
  apply(plan) {
    if (!canBuildOn(terrainOf(plan, field)) || placeAt(plan, field)) return plan;
    const place: Place = {
      id: newId('o', plan.places),
      kind,
      name,
      numbers: firstNumber(plan, kind),
      field,
    };
    return settle({ ...plan, places: [...plan.places, place] });
  },
});

const firstNumber = (plan: Plan, kind: PlaceKind): number[] => {
  const number = nextNumber(plan, kind);
  return number === null ? [] : [number];
};

/** Changes name or kind. A change of kind assigns a new number. */
export const updatePlace = (
  id: string,
  change: { name?: string; kind?: PlaceKind },
): Command => ({
  label: change.kind ? 'Ortsart ändern' : 'Umbenennen',
  apply(plan) {
    const old = plan.places.find((p) => p.id === id);
    if (!old) return plan;
    const next: Place = { ...old, ...change };
    if (next.name === old.name && next.kind === old.kind) return plan;
    if (next.kind !== old.kind) next.numbers = firstNumber(plan, next.kind);
    return { ...plan, places: plan.places.map((p) => (p === old ? next : p)) };
  },
});

const swapNumber = (place: Place, remove: number | null, add: number | null): Place => ({
  ...place,
  numbers: [...place.numbers.filter((n) => n !== remove), ...(add === null ? [] : [add])].sort(
    (a, b) => a - b,
  ),
});

/** Gives a place another number. If it already belongs to another place, that one loses it. */
export const addNumber = (id: string, number: number): Command => ({
  label: 'Nummer hinzufügen',
  apply(plan) {
    const place = plan.places.find((p) => p.id === id);
    if (!place || place.numbers.length >= maxNumbers(place.kind)) return plan;
    if (place.numbers.includes(number) || !numbersFor(plan, place.kind).includes(number)) return plan;
    const owner = numberOwners(plan, place.kind).get(number);
    return {
      ...plan,
      places: plan.places.map((p) =>
        p === place ? swapNumber(p, null, number) : p === owner ? swapNumber(p, number, null) : p,
      ),
    };
  },
});

export const removeNumber = (id: string, number: number): Command => ({
  label: 'Nummer entfernen',
  apply(plan) {
    const place = plan.places.find((p) => p.id === id);
    if (!place?.numbers.includes(number)) return plan;
    return {
      ...plan,
      places: plan.places.map((p) => (p === place ? swapNumber(p, number, null) : p)),
    };
  },
});

/**
 * Replaces a number, the old one becomes free. If the new one already belongs to another place, that one
 * loses it.
 * There is no swapping: otherwise the numbers of one region would suddenly lie far apart.
 */
export const changeNumber = (id: string, from: number, to: number): Command => ({
  label: 'Nummer ändern',
  apply(plan) {
    const place = plan.places.find((p) => p.id === id);
    if (!place?.numbers.includes(from) || place.numbers.includes(to)) return plan;
    if (!numbersFor(plan, place.kind).includes(to)) return plan;
    const owner = numberOwners(plan, place.kind).get(to);
    return {
      ...plan,
      places: plan.places.map((p) =>
        p === place ? swapNumber(p, from, to) : p === owner ? swapNumber(p, to, null) : p,
      ),
    };
  },
});

/** Moves a place; ferries that dock there move along. */
export const movePlace = (id: string, to: FieldKey): Command => ({
  label: 'Ort verschieben',
  apply(plan) {
    const place = plan.places.find((p) => p.id === id);
    if (!place || place.field === to) return plan;
    if (!canBuildOn(terrainOf(plan, to)) || placeAt(plan, to)) return plan;
    const follow = (field: FieldKey) => (field === place.field ? to : field);
    return settle({
      ...plan,
      places: plan.places.map((p) => (p === place ? { ...p, field: to } : p)),
      ferries: plan.ferries
        .map((f) => ({ ...f, from: follow(f.from), to: follow(f.to) }))
        .filter((f) => f.from !== f.to),
    });
  },
});

export const removePlaces = (ids: Iterable<string>): Command => ({
  label: 'Ort löschen',
  apply(plan) {
    const gone = new Set(ids);
    const places = plan.places.filter((p) => !gone.has(p.id));
    return places.length === plan.places.length ? plan : settle({ ...plan, places });
  },
});

export const renumberPlaces = (): Command => ({
  label: 'Orte nummerieren',
  apply: (plan) =>
    plan.places.length ? { ...plan, places: numberPlaces(plan.places, undefined, diceOf(plan)) } : plan,
});

/** What happens to the numbers when the dice change: they stay where possible, or all are dealt anew. */
export type DiceMode = 'keep' | 'renumber';

export interface DiceChange {
  suggested: DiceMode;
  /** `false`: the numbers change their number of digits, so they can only be dealt anew. */
  canKeep: boolean;
  /** Towns that lose at least one of their numbers with `keep`. */
  losing: readonly Place[];
  /** Towns that end up without any number with `renumber`. */
  unnumbered: readonly Place[];
}

/** What changing the dice would do, before it is done. */
export function diceChange(plan: Plan, dice: Dice): DiceChange {
  const towns = plan.places.filter((p) => p.kind === 'town');
  const numbered = towns.some((p) => p.numbers.length > 0);
  const next = new Set(townNumbers(dice));
  const canKeep = !numbered || diceOf(plan).length === dice.length;
  const allStay = townNumbers(diceOf(plan)).every((n) => next.has(n));
  return {
    canKeep,
    suggested: canKeep && (!numbered || allStay) ? 'keep' : 'renumber',
    losing: canKeep ? towns.filter((p) => p.numbers.some((n) => !next.has(n))) : towns.filter((p) => p.numbers.length),
    unnumbered: numberPlaces(plan.places, undefined, dice).filter((p) => p.kind === 'town' && !p.numbers.length),
  };
}

const settingsFor = (plan: Plan, dice: Dice): Pick<Plan, 'settings'> =>
  plan.settings
    ? { settings: { ...plan.settings, numbers: wishFor(plan.settings.numbers, diceOf(plan), dice) } }
    : {};

/** Changes the dice of the plan in one step. Places, terrain and everything drawn stay. */
export const changeDice = (dice: Dice, mode: DiceMode): Command => ({
  label: 'Würfel ändern',
  apply(plan) {
    if (dice.join() === diceOf(plan).join()) return plan;
    const next = new Set(townNumbers(dice));
    const places =
      mode === 'renumber' || !diceChange(plan, dice).canKeep
        ? numberPlaces(plan.places, undefined, dice)
        : plan.places.map((p) =>
            p.kind === 'town' && p.numbers.some((n) => !next.has(n))
              ? { ...p, numbers: p.numbers.filter((n) => next.has(n)) }
              : p,
          );
    const { dice: _, ...rest } = plan;
    return { ...rest, ...(!isDefaultDice(dice) && { dice }), ...settingsFor(plan, dice), places };
  },
});

/** Without a water connection or for a duplicate route nothing changes. */
export const addFerry = (from: FieldKey, to: FieldKey): Command => ({
  label: 'Fähre anlegen',
  apply(plan) {
    const double = plan.ferries.some(
      (f) => (f.from === from && f.to === to) || (f.from === to && f.to === from),
    );
    const path = double ? null : findFerryPath(plan, from, to);
    if (!path) return plan;
    return settle({
      ...plan,
      ferries: [...plan.ferries, { id: newId('f', plan.ferries), from, to, path }],
    });
  },
});

export const removeFerries = (ids: Iterable<string>): Command => ({
  label: 'Fähre löschen',
  apply(plan) {
    const gone = new Set(ids);
    const ferries = plan.ferries.filter((f) => !gone.has(f.id));
    return ferries.length === plan.ferries.length ? plan : settle({ ...plan, ferries });
  },
});

/** Several commands as one step. */
export const combine = (label: string, commands: readonly Command[]): Command => ({
  label,
  apply: (plan) => commands.reduce((p, c) => c.apply(p), plan),
});

/** Fields under the brush, on the map rim too: 1 field or a patch 3 fields wide. */
export function brushFields(plan: Plan, center: Field, size: 1 | 3): Field[] {
  const fields = size === 1 ? [center] : [center, ...neighbors(center.col, center.row)];
  return fields.filter((f) => surfaceAt(plan, f.col, f.row) !== undefined);
}
