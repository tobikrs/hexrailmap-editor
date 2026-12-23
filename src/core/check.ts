/** Spielbarkeits-Check: Was steht dem Spielen auf diesem Plan im Weg? */
import { isFerryIntact, landAreas } from './ferries.ts';
import { fieldDistance, parseField, type FieldKey } from './hex.ts';
import {
  canBuildOn,
  describeField,
  numberLabel,
  numbersFor,
  placeAt,
  placeLabel,
  terrainOf,
  type Ferry,
  type Place,
  type PlaceKind,
  type Plan,
} from './plan.ts';

export type Severity = 'error' | 'warning';

/** Stelle auf der Karte: das Feld und was dort ausgewählt wird. */
export interface Target {
  type: 'place' | 'ferry';
  id: string;
  field: FieldKey;
}

export interface Finding {
  severity: Severity;
  text: string;
  /** Fehlt bei Befunden, die den ganzen Plan betreffen. */
  target?: Target;
}

/** Orte mit weniger Abstand (in Feldern) liegen zu dicht; der Generator hält ihn immer ein. */
export const MIN_PLACE_DISTANCE = 2;

const atPlace = (place: Place): Target => ({ type: 'place', id: place.id, field: place.field });
const atFerry = (ferry: Ferry): Target => ({ type: 'ferry', id: ferry.id, field: ferry.from });

const nameOf = (place: Place): string => {
  const kind = place.kind === 'town' ? 'Ort' : 'Sonderziel';
  const label = placeLabel(place);
  const name = place.name || `${kind} ohne Namen (${describeField(place.field)})`;
  return label ? `${name} (${label})` : name;
};

/** Befunde, Fehler zuerst. Eine leere Liste heißt: Der Plan ist spielbar. */
export function checkPlan(plan: Plan): Finding[] {
  const findings: Finding[] = [];
  const error = (text: string, target?: Target) =>
    findings.push({ severity: 'error', text, ...(target && { target }) });
  const warn = (text: string, target?: Target) =>
    findings.push({ severity: 'warning', text, ...(target && { target }) });

  checkNumbers(plan, 'town', error, warn);
  checkNumbers(plan, 'special', error, warn);
  checkPositions(plan, error, warn);
  checkFerries(plan, error, warn);

  return findings.sort((a, b) => Number(a.severity === 'warning') - Number(b.severity === 'warning'));
}

type Report = (text: string, target?: Target) => void;

function checkNumbers(plan: Plan, kind: PlaceKind, error: Report, warn: Report): void {
  const places = plan.places.filter((p) => p.kind === kind);
  // Nicht über `numberOwners`: Das würde doppelte Nummern verdecken.
  const owners = new Map<number, Place[]>();
  for (const place of places) {
    for (const n of place.numbers) owners.set(n, [...(owners.get(n) ?? []), place]);
    if (place.numbers.length === 0) warn(`${nameOf(place)} hat keine Nummer.`, atPlace(place));
  }
  for (const [n, list] of owners) {
    if (list.length < 2) continue;
    error(
      `Nummer ${numberLabel(kind, n)} ist doppelt vergeben: ${list.map(nameOf).join(' und ')}.`,
      atPlace(list[1]!),
    );
  }
  const all = numbersFor(kind);
  const missing = all.filter((n) => !owners.has(n));
  if (missing.length === 0) return;
  const list = missing.map((n) => numberLabel(kind, n)).join(', ');
  if (kind === 'town') {
    const count = missing.length === 1 ? '1 Nummer fehlt' : `${missing.length} Nummern fehlen`;
    error(missing.length === all.length ? 'Keine der 36 Nummern ist vergeben.' : `${count}: ${list}.`);
  } else {
    warn(`${missing.length === 1 ? 'Ein Sonderziel fehlt' : 'Sonderziele fehlen'}: ${list}.`);
  }
}

function checkPositions(plan: Plan, error: Report, warn: Report): void {
  const reachable: Place[] = [];
  for (const place of plan.places) {
    if (!place.name) {
      const kind = place.kind === 'town' ? 'Ort' : 'Sonderziel';
      warn(`${kind} auf ${describeField(place.field)} hat keinen Namen.`, atPlace(place));
    }
    const terrain = terrainOf(plan, place.field);
    if (canBuildOn(terrain)) reachable.push(place);
    else {
      const where = terrain === 'abroad' ? 'im Ausland' : 'im Wasser';
      error(`${nameOf(place)} liegt ${where}.`, atPlace(place));
    }
  }

  // Hauptnetz ist der Verbund mit den meisten Orten, bei Gleichstand der größere.
  const { masses, joined } = landAreas(plan);
  const groupOf = new Map<number, number>();
  masses.forEach((mass, m) => mass.forEach((f) => groupOf.set(f, joined[m]!)));
  const group = (place: Place) => {
    const { col, row } = parseField(place.field);
    return groupOf.get(row * plan.cols + col)!;
  };
  const weight = new Map<number, number>();
  masses.forEach((mass, m) => {
    weight.set(joined[m]!, (weight.get(joined[m]!) ?? 0) + mass.length / (plan.terrain.length + 1));
  });
  for (const place of reachable) weight.set(group(place), weight.get(group(place))! + 1);
  const main = [...weight].sort(([, a], [, b]) => b - a)[0]?.[0];
  for (const place of reachable) {
    if (group(place) === main) continue;
    error(`${nameOf(place)} ist weder über Land noch per Fähre erreichbar.`, atPlace(place));
  }

  plan.places.forEach((place, i) => {
    for (const other of plan.places.slice(0, i)) {
      if (fieldDistance(parseField(place.field), parseField(other.field)) >= MIN_PLACE_DISTANCE) {
        continue;
      }
      warn(`${nameOf(place)} und ${nameOf(other)} liegen direkt nebeneinander.`, atPlace(place));
    }
  });
}

function checkFerries(plan: Plan, error: Report, warn: Report): void {
  const stop = (field: FieldKey) => placeAt(plan, field)?.name || `Hafen (${describeField(field)})`;
  const seen = new Set<string>();
  for (const ferry of plan.ferries) {
    const name = `Fähre ${stop(ferry.from)} – ${stop(ferry.to)}`;
    if (!isFerryIntact(plan, ferry)) {
      error(`${name} hat keine Verbindung über Wasser.`, atFerry(ferry));
    }
    const ends = [ferry.from, ferry.to].sort().join('|');
    if (seen.has(ends)) warn(`${name} gibt es doppelt.`, atFerry(ferry));
    seen.add(ends);
  }
}
