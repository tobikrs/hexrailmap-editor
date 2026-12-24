/** Spielbarkeits-Check: Was steht dem Spielen auf diesem Plan im Weg? */
import { isFerryIntact, landAreas } from './ferries.ts';
import { fieldDistance, parseField, type FieldKey } from './hex.ts';
import {
  canBuildOn,
  describeField,
  diceOf,
  numbersFor,
  inGame,
  PLACE_NAMES,
  placeAt,
  terrainOf,
  type Ferry,
  type Place,
  type PlaceKind,
  type Plan,
} from './plan.ts';
import { numberLabel, placeLabel, type Dice } from './dice.ts';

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

const nameOf = (dice: Dice, place: Place): string => {
  const kind = PLACE_NAMES[place.kind];
  const label = placeLabel(dice, place);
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
  const dice = diceOf(plan);
  // Nicht über `numberOwners`: Das würde doppelte Nummern verdecken.
  const owners = new Map<number, Place[]>();
  for (const place of places) {
    for (const n of place.numbers) owners.set(n, [...(owners.get(n) ?? []), place]);
    if (place.numbers.length === 0) warn(`${nameOf(dice, place)} hat keine Nummer.`, atPlace(place));
  }
  for (const [n, list] of owners) {
    if (list.length < 2) continue;
    error(
      `Nummer ${numberLabel(dice, kind, n)} ist doppelt vergeben: ${list.map((p) => nameOf(dice, p)).join(' und ')}.`,
      atPlace(list[1]!),
    );
  }
  const all = numbersFor(plan, kind);
  const missing = all.filter((n) => !owners.has(n));
  if (missing.length === 0) return;
  if (kind === 'town') {
    // Free numbers do not stop a game, only a plan without any number does.
    if (missing.length === all.length) error(`Keine der ${all.length} Nummern ist vergeben.`);
    else if (missing.length === 1) {
      warn(`1 von ${all.length} Nummern ist frei. Wer sie würfelt, nimmt die nächste vergebene.`);
    } else {
      warn(`${missing.length} von ${all.length} Nummern sind frei. Wer eine davon würfelt, nimmt die nächste vergebene.`);
    }
  } else {
    const list = missing.map((n) => numberLabel(dice, kind, n)).join(', ');
    warn(`${missing.length === 1 ? 'Ein Sonderziel fehlt' : 'Sonderziele fehlen'}: ${list}.`);
  }
}

function checkPositions(plan: Plan, error: Report, warn: Report): void {
  const reachable: Place[] = [];
  const dice = diceOf(plan);
  const places = plan.places.filter(inGame);
  for (const place of places) {
    if (!place.name) {
      warn(`${PLACE_NAMES[place.kind]} auf ${describeField(place.field)} hat keinen Namen.`, atPlace(place));
    }
    if (canBuildOn(terrainOf(plan, place.field))) reachable.push(place);
    else error(`${nameOf(dice, place)} liegt im Wasser.`, atPlace(place));
  }

  // Hauptnetz ist der Verbund mit den meisten Orten, bei Gleichstand der größere.
  const { masses, joined } = landAreas(plan);
  const group = groupsOf(plan, masses, joined);
  const weight = new Map<number, number>();
  masses.forEach((mass, m) => {
    weight.set(joined[m]!, (weight.get(joined[m]!) ?? 0) + mass.length / (plan.terrain.length + 1));
  });
  for (const place of reachable) weight.set(group(place), weight.get(group(place))! + 1);
  const main = [...weight].sort(([, a], [, b]) => b - a)[0]?.[0];
  const cut = reachable.filter((place) => group(place) !== main);
  if (cut.length) {
    // Was ohne Grenzen verbunden wäre, trennt die Grenze ab, nicht das Wasser.
    const open = landAreas({ ...plan, borders: new Set() });
    const openGroup = groupsOf(plan, open.masses, open.joined);
    const home = new Set(reachable.filter((place) => group(place) === main).map(openGroup));
    for (const place of cut) {
      const reason = home.has(openGroup(place))
        ? 'liegt hinter einer Grenze und ist nicht erreichbar.'
        : 'ist weder über Land noch per Fähre erreichbar.';
      error(`${nameOf(dice, place)} ${reason}`, atPlace(place));
    }
  }

  places.forEach((place, i) => {
    for (const other of places.slice(0, i)) {
      if (fieldDistance(parseField(place.field), parseField(other.field)) >= MIN_PLACE_DISTANCE) {
        continue;
      }
      warn(`${nameOf(dice, place)} und ${nameOf(dice, other)} liegen direkt nebeneinander.`, atPlace(place));
    }
  });
}

/** Der Verbund, zu dem ein Ort gehört. */
function groupsOf(plan: Plan, masses: number[][], joined: number[]): (place: Place) => number {
  const groupOf = new Map<number, number>();
  masses.forEach((mass, m) => mass.forEach((f) => groupOf.set(f, joined[m]!)));
  return (place) => {
    const { col, row } = parseField(place.field);
    return groupOf.get(row * plan.cols + col)!;
  };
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
