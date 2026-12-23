/** Orte und Sonderziele auswählen und auf Felder setzen. */
import { boardSize, distance, fieldDistance, HEX_MM, type Point } from '../../core/hex.ts';
import type { Place } from '../../core/plan.ts';
import { indexAt, keyOf, type Board } from './board.ts';
import type { Settlement, SettlementKind } from './types.ts';
import type { Coast } from './water.ts';

/** Feldbreite in Metern, unter der Stadtteile als Orte zählen. */
export const CITY_SCALE = 2500;
/**
 * Mindestabstand in Feldern und Zahl der wichtigsten Orte zur Auswahl (Vielfaches der gewünschten
 * Zahl), nacheinander versucht. Lieber etwas enger als mit unbedeutenden Orten.
 */
const ATTEMPTS = [
  [4, 2.5],
  [4, 5],
  [3, 2.5],
  [3, 5],
  [4, Infinity],
  [3, Infinity],
  [2, 5],
  [2, Infinity],
] as const;

/** Inselgröße in Feldern, bis zu der ein Ort auch auf ein übernächstes Feld rücken darf. */
const SMALL_ISLAND = 3;

const REGION_WEIGHT: Record<SettlementKind, number> = {
  city: 100,
  town: 66,
  village: 34,
  suburb: 0,
  hamlet: 14,
  quarter: 0,
  neighbourhood: 0,
  island: 8,
};
const CITY_WEIGHT: Record<SettlementKind, number> = {
  city: 100,
  town: 78,
  suburb: 62,
  quarter: 44,
  village: 40,
  neighbourhood: 26,
  hamlet: 22,
  island: 8,
};

/** Bedeutung eines Orts, 0 = kommt nicht in Frage. */
export function importance(s: Settlement, metersPerField: number): number {
  const weight = (metersPerField < CITY_SCALE ? CITY_WEIGHT : REGION_WEIGHT)[s.kind];
  if (weight === 0) return 0;
  return Math.max(1, weight + (s.capital ? 30 : 0) - Math.min(s.rank, 20) - 5 * s.detail + 25);
}

export interface Spot {
  settlement: Settlement;
  field: number;
  value: number;
}

/**
 * Ordnet jedem Ort im Plan ein erlaubtes Feld zu. Liegt sein Feld im Wasser oder Ausland, rückt er
 * auf ein benachbartes Feld derselben Landmasse. Kleine Inseln bestehen aus einem einzigen Feld,
 * dort darf der Weg etwas weiter sein.
 */
export function findSpots(
  board: Board,
  coast: Coast,
  settlements: readonly Settlement[],
  allowed: (field: number) => boolean,
  metersPerField: number,
): Spot[] {
  const spots: Spot[] = [];
  for (const settlement of settlements) {
    const value = importance(settlement, metersPerField);
    const own = indexAt(board, settlement.at);
    if (value === 0 || own < 0) continue;
    const mass = coast.massAt(settlement.at);
    const small = mass >= 0 && coast.land.area[mass]! < SMALL_ISLAND;
    const near = [own, ...board.near[own]!];
    const field = (small ? [...new Set(near.flatMap((f) => [f, ...board.near[f]!]))] : near)
      .filter((f) => allowed(f) && (mass < 0 || coast.landOf[f] === mass))
      .map((f) => ({ f, d: distance(board.center[f]!, settlement.at) + (f === own ? -HEX_MM : 0) }))
      .filter(({ d }) => d < (small ? 2.4 : 1.05) * HEX_MM)
      .sort((a, b) => a.d - b.d || a.f - b.f)[0]?.f;
    if (field !== undefined) spots.push({ settlement, field, value });
  }
  return spots.sort(
    (a, b) => b.value - a.value || a.settlement.name.localeCompare(b.settlement.name),
  );
}

const fieldsApart = (board: Board, a: number, b: number): number =>
  fieldDistance(
    { col: a % board.cols, row: Math.floor(a / board.cols) },
    { col: b % board.cols, row: Math.floor(b / board.cols) },
  );

export interface Special {
  name: string;
  field: number;
}

/**
 * Wählt nach Bedeutung mit Mindestabstand. `required` (etwa Inselorte an einer Fähre) kommt zuerst
 * und darf enger stehen, `specials` halten ihre Felder und Namen frei.
 */
export function chooseTowns(
  board: Board,
  spots: readonly Spot[],
  count: number,
  required: readonly Spot[] = [],
  specials: readonly Special[] = [],
): Spot[] {
  let best: Spot[] = [];
  for (const [spacing, pool] of ATTEMPTS) {
    const chosen: Spot[] = [];
    const names = new Set(specials.map((s) => s.name));
    const add = (spot: Spot, apart: number) => {
      const { name } = spot.settlement;
      if (chosen.length === count || names.has(name)) return;
      if (chosen.some((c) => fieldsApart(board, c.field, spot.field) < apart)) return;
      if (specials.some((s) => fieldsApart(board, s.field, spot.field) < 2)) return;
      names.add(name);
      chosen.push(spot);
    };
    for (const spot of required) add(spot, 2);
    for (const spot of spots.slice(0, pool * count)) add(spot, spacing);
    if (chosen.length > best.length) best = chosen;
    if (best.length >= count) break;
  }
  return best;
}

/** Mindestabstand der Sonderziele, damit sie sich rund um den Plan verteilen. */
const specialSpacing = (board: Board) => Math.max(3, Math.round((board.cols + board.rows) / 9));

/** Große Orte außerhalb des Plans, gesetzt auf das letzte erreichbare Feld in ihrer Richtung. */
export function chooseSpecials(
  board: Board,
  settlements: readonly Settlement[],
  allowed: (field: number) => boolean,
  count: number,
): Special[] {
  const size = boardSize(board.cols, board.rows);
  const middle: Point = { x: size.width / 2, y: size.height / 2 };
  const onEdge = (f: number) => board.near[f]!.length < 6;
  const targets = settlements
    .filter((s) => (s.kind === 'city' || s.kind === 'town') && indexAt(board, s.at) < 0)
    .flatMap((s) => {
      // 0 = am Planrand, 1 = eine Planbreite davor.
      const beyond =
        Math.hypot(
          Math.max(0, -s.at.x, s.at.x - size.width),
          Math.max(0, -s.at.y, s.at.y - size.height),
        ) / size.width;
      const field = beyond < 1 ? lastField(board, middle, s.at, allowed) : null;
      if (field === null) return [];
      const value =
        // Am Planrand passt das Ziel am besten, an einer Küste oder Grenze im Plan weniger.
        (importance({ ...s, capital: false }, Infinity) + (s.capital ? 8 : 0) - 70 * beyond) *
        (onEdge(field) ? 1 : 0.5);
      return value > 0 ? [{ name: s.name, field, value }] : [];
    })
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  const chosen: Special[] = [];
  for (const spacing of [specialSpacing(board), 3]) {
    for (const { name, field } of targets) {
      if (chosen.length >= count || chosen.some((c) => c.name === name)) continue;
      if (chosen.some((c) => fieldsApart(board, c.field, field) < spacing)) continue;
      chosen.push({ name, field });
    }
  }
  return chosen;
}

/** Füllt fehlende Sonderziele mit Orten aus dem Plan auf, Hafenorte zuerst. */
export function addSpecials(
  board: Board,
  specials: readonly Special[],
  spots: readonly Spot[],
  towns: readonly Spot[],
  isShore: (field: number) => boolean,
  count: number,
): Special[] {
  const chosen = [...specials];
  const names = new Set([...specials, ...towns.map((t) => t.settlement)].map((p) => p.name));
  const ranked = [...spots.filter((s) => isShore(s.field)), ...spots.filter((s) => !isShore(s.field))];
  for (const { settlement, field } of ranked) {
    if (chosen.length >= count) break;
    if (names.has(settlement.name)) continue;
    if (chosen.some((c) => fieldsApart(board, c.field, field) < specialSpacing(board))) continue;
    if (towns.some((t) => fieldsApart(board, t.field, field) < 2)) continue;
    names.add(settlement.name);
    chosen.push({ name: settlement.name, field });
  }
  return chosen;
}

/** Letztes erlaubtes Feld auf der Geraden vom Mittelpunkt zum Ziel, mit etwas Spielraum zur Seite. */
function lastField(
  board: Board,
  from: Point,
  to: Point,
  allowed: (field: number) => boolean,
): number | null {
  const steps = Math.ceil(distance(from, to) / (HEX_MM / 3));
  let last: number | null = null;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
    const field = indexAt(board, p);
    if (field < 0) break;
    if (allowed(field)) last = field;
    else {
      const beside = board.near[field]!.find((n) => allowed(n) && board.near[n]!.length < 6);
      if (beside !== undefined && board.near[field]!.length < 6) last = beside;
    }
  }
  return last;
}

export function toPlaces(
  board: Board,
  towns: readonly Spot[],
  specials: readonly Special[],
): Place[] {
  return [
    ...towns.map((t) => ({ kind: 'town' as const, name: t.settlement.name, field: t.field })),
    ...specials.map((s) => ({ kind: 'special' as const, name: s.name, field: s.field })),
  ].map((p, i) => ({ id: `o${i + 1}`, number: null, ...p, field: keyOf(board, p.field) }));
}
