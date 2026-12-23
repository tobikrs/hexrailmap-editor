import { findFerryPath, repairFerries } from './ferries.ts';
import {
  fieldKey,
  inBoard,
  neighbors,
  type EdgeKey,
  type Field,
  type FieldKey,
} from './hex.ts';
import { nextNumber, numberPlaces } from './numbering.ts';
import {
  canBuildOn,
  canCarryRiver,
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
import { automaticRim, canCarryBorder, surfaceAt, withRim } from './rim.ts';

/**
 * Ein Befehl: Beschriftung für „Rückgängig“ und eine Funktion von altem zu neuem Plan.
 * Gibt sie denselben Plan zurück, hat sich nichts geändert und es entsteht kein Schritt.
 */
export interface Command {
  label: string;
  apply(plan: Plan): Plan;
}

/** Stellt nach jeder Änderung die Regeln des Plans her: Flüsse und Grenzen nur an Land, Fähren, Häfen. */
function settle(plan: Plan): Plan {
  let next = plan;
  const rivers = [...plan.rivers].filter((edge) => canCarryRiver(plan, edge));
  if (rivers.length !== plan.rivers.size) next = { ...next, rivers: new Set(rivers) };
  const borders = [...plan.borders].filter((edge) => canCarryBorder(plan, edge));
  if (borders.length !== plan.borders.size) next = { ...next, borders: new Set(borders) };
  next = repairFerries(next);
  return syncHarbours(next);
}

/** Häfen gibt es genau an Fährenden ohne Ort. */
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

/** Ersetzt den ganzen Plan in einem Schritt (Laden, neuer Plan, Generator). */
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

/** Kartenrand wieder automatisch aus den Nachbarfeldern ableiten. */
export const resetRim = (field: Field): Command => ({
  label: 'Kartenrand zurücksetzen',
  apply(plan) {
    const reset = withRim(plan, [[field, automaticRim(plan, field.col, field.row)]]);
    return reset === plan ? plan : settle(reset);
  },
});

/** Zusammenhängende Felder gleichen Geländes, mit dem Kartenrand daneben. */
export function connectedArea(plan: Plan, start: Field): Field[] {
  const terrain = surfaceAt(plan, start.col, start.row);
  if (terrain === undefined) return [];
  const seen = new Set([fieldKey(start.col, start.row)]);
  const area = [start];
  for (const field of area) {
    // Am Rand entlang geht es nicht weiter, sonst verbände er getrennte Flächen.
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

/** Fluss oder Grenze: je eine Menge von Kanten. Was eine Kante nicht tragen kann, wird übergangen. */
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

/** Setzt einen Ort mit der nächsten freien Nummer, sofern das Feld frei und bebaubar ist. */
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

/** Ändert Name oder Art. Ein Wechsel der Art vergibt eine neue Nummer. */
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

/** Gibt einem Ort eine weitere Nummer. Gehört sie schon einem anderen Ort, verliert er sie. */
export const addNumber = (id: string, number: number): Command => ({
  label: 'Nummer hinzufügen',
  apply(plan) {
    const place = plan.places.find((p) => p.id === id);
    if (!place || place.numbers.length >= maxNumbers(place.kind)) return plan;
    if (place.numbers.includes(number) || !numbersFor(place.kind).includes(number)) return plan;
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

/** Ersetzt eine Nummer. Gehört die neue schon einem anderen Ort, tauschen beide. */
export const changeNumber = (id: string, from: number, to: number): Command => ({
  label: 'Nummer ändern',
  apply(plan) {
    const place = plan.places.find((p) => p.id === id);
    if (!place?.numbers.includes(from) || place.numbers.includes(to)) return plan;
    if (!numbersFor(place.kind).includes(to)) return plan;
    const owner = numberOwners(plan, place.kind).get(to);
    return {
      ...plan,
      places: plan.places.map((p) =>
        p === place ? swapNumber(p, from, to) : p === owner ? swapNumber(p, to, from) : p,
      ),
    };
  },
});

/** Verschiebt einen Ort; Fähren, die dort anlegen, wandern mit. */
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
  apply: (plan) => (plan.places.length ? { ...plan, places: numberPlaces(plan.places) } : plan),
});

/** Ohne Wasserverbindung oder bei doppelter Strecke ändert sich nichts. */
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

/** Mehrere Befehle als ein Schritt. */
export const combine = (label: string, commands: readonly Command[]): Command => ({
  label,
  apply: (plan) => commands.reduce((p, c) => c.apply(p), plan),
});

/** Felder unter dem Pinsel, auch am Kartenrand: 1 Feld oder ein Fleck von 3 Feldern Breite. */
export function brushFields(plan: Plan, center: Field, size: 1 | 3): Field[] {
  const fields = size === 1 ? [center] : [center, ...neighbors(center.col, center.row)];
  return fields.filter((f) => surfaceAt(plan, f.col, f.row) !== undefined);
}
