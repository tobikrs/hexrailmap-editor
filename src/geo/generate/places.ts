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

/** Mindestabstand rund um Inselorte an einer Fähre. */
const ISLAND_SPACING = 2;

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

/**
 * Abzug für nachgeladene Orte: Sie füllen nur auf. Die Hauptzoomstufe zeigt je Umgebung die
 * wichtigsten Orte, sonst verdrängten Großstädte aus Ballungsräumen etwa Passau.
 */
const ADDED_PENALTY = 32;

/** Bedeutung eines Orts, 0 = kommt nicht in Frage. */
export function importance(s: Settlement, metersPerField: number): number {
  const weight = (metersPerField < CITY_SCALE ? CITY_WEIGHT : REGION_WEIGHT)[s.kind];
  if (weight === 0) return 0;
  const added = metersPerField >= CITY_SCALE && s.detail > 1 ? ADDED_PENALTY : 0;
  return Math.max(1, weight + (s.capital ? 30 : 0) - Math.min(s.rank, 20) - 5 * s.detail + 25 - added);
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
 * und darf enger stehen, `specials` halten ihre Felder und Namen frei. Einen wichtigeren Ort hält ein
 * Inselort nur auf `ISLAND_SPACING` fern, sonst verdrängte ein Inselchen im Hafen etwa Helsinki.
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
      const near = (c: Spot) =>
        fieldsApart(board, c.field, spot.field) <
        (required.includes(c) && spot.value > c.value ? ISLAND_SPACING : apart);
      if (chosen.some(near)) return;
      if (specials.some((s) => fieldsApart(board, s.field, spot.field) < 2)) return;
      names.add(name);
      chosen.push(spot);
    };
    for (const spot of required) add(spot, ISLAND_SPACING);
    for (const spot of spots.slice(0, pool * count)) add(spot, spacing);
    if (chosen.length > best.length) best = chosen;
    if (best.length >= count) break;
  }
  return best;
}

/** Höchstens so viele Städte je Plan mit 36 Nummern bekommen zwei Nummern. */
const MAX_DOUBLES = 4;
/** Vorsprung in `stature`, ab dem die erste Stadt klar herausragt und drei Nummern bekommt. */
const TRIPLE_LEAD = 4;

/**
 * Stellung einer Stadt nur nach Rang, Hauptstadt und Art. Anders als `importance` ohne die
 * Detailstufe: Die trennt auch Orte, zwischen denen die Kartendaten keinen Unterschied machen.
 */
export function stature({ kind, rank, capital }: Settlement): number {
  const base = kind === 'city' ? 0 : kind === 'town' ? -10 : -20;
  return base + (capital ? 3 : 0) - Math.min(rank, 20);
}

export interface NumberedSpot extends Spot {
  /** Zahl der Nummern, die der Ort bekommt. */
  count: number;
}

/**
 * Verteilt `numbers` Nummern auf die gewählten Orte. Nur Großstädte und Hauptstädte kommen für
 * mehrere in Frage, und nur bis zu der Stelle, an der die Stellung am stärksten sinkt:
 * Gleichrangige Städte werden gleich behandelt. Für die zusätzlichen Nummern entfallen die zuletzt gewählten Orte.
 */
export function shareNumbers(towns: readonly Spot[], numbers: number): NumberedSpot[] {
  const ranked = [...towns].sort((a, b) => stature(b.settlement) - stature(a.settlement));
  const value = (i: number) => (ranked[i] ? stature(ranked[i].settlement) : -Infinity);
  const big = ranked.findIndex(({ settlement: s }) => s.kind !== 'city' && !s.capital);
  const cities = big < 0 ? ranked.length : big;

  const triple = numbers >= 24 && cities > 0 && ranked.length > 1 && value(0) - value(1) >= TRIPLE_LEAD;
  const doubles = Math.min(MAX_DOUBLES, Math.floor(numbers / 9));
  // Schnitt hinter der Stadt mit dem größten Abstand zur nächsten, bei Gleichstand der spätere.
  const first = triple ? 1 : 0;
  const most = Math.min(cities, first + doubles);
  let several = first;
  let widest = 1;
  for (let k = first + 1; k <= most; k++) {
    const gap = value(k - 1) - value(k);
    if (gap < widest) continue;
    widest = gap;
    several = k;
  }

  const counts = new Map(ranked.slice(0, several).map((spot, i) => [spot, triple && i === 0 ? 3 : 2]));
  const chosen = towns.map((spot) => ({ ...spot, count: counts.get(spot) ?? 1 }));
  let total = chosen.reduce((sum, spot) => sum + spot.count, 0);
  while (total > numbers) {
    const last = chosen.findLastIndex((spot) => spot.count === 1);
    chosen.splice(last, 1);
    total--;
  }
  return chosen;
}

/** Mindestabstand der Sonderziele, damit sie sich rund um den Plan verteilen. */
const specialSpacing = (board: Board) => Math.max(3, Math.round((board.cols + board.rows) / 9));

/** Wohin ein Sonderziel an der Grenze führt. `at` ist die Lage der Stadt, ohne sie ist das Land gemeint. */
export interface Goal {
  name: string;
  at: Point | null;
}

/**
 * Nachbarländer als Sonderziele, je eines an der gemeinsamen Grenze: in ihrer Mitte oder, wenn
 * `goalOf` eine Stadt nennt, möglichst nahe an dieser. Das erste ist das mit der
 * längsten Grenze. Gibt es mehr als `count`, zählt vor allem der Abstand zu den schon gewählten,
 * damit sie sich rund um den Plan verteilen, dazu die Länge der Grenze.
 * `keepClear` sind Felder wichtiger Orte, die möglichst nicht verdrängt werden sollen.
 */
export function neighbourSpecials(
  board: Board,
  borders: ReadonlyMap<string, readonly number[]>,
  goalOf: (country: string) => Goal,
  keepClear: readonly number[],
  count: number,
): Special[] {
  const chosen: Special[] = [];
  const open = new Map([...borders].sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1)));
  while (chosen.length < count) {
    let best: { id: string; field: number; score: number } | null = null;
    for (const [id, border] of open) {
      const free = border.filter((f) => chosen.every((c) => fieldsApart(board, c.field, f) >= 2));
      const clear = free.filter((f) => keepClear.every((k) => fieldsApart(board, k, f) >= 2));
      const { at } = goalOf(id);
      const fields = clear.length ? clear : free;
      const field = at ? nearestTo(board, fields, at) : middleOf(board, fields, border);
      if (field === null) continue;
      const apart = Math.min(...chosen.map((c) => fieldsApart(board, c.field, field)));
      const score = apart + border.length / 2;
      if (!best || score > best.score) best = { id, field, score };
    }
    if (!best) break;
    open.delete(best.id);
    chosen.push({ name: goalOf(best.id).name, field: best.field });
  }
  return chosen;
}

const nearestTo = (board: Board, fields: readonly number[], at: Point): number | null =>
  [...fields].sort(
    (a, b) => distance(board.center[a]!, at) - distance(board.center[b]!, at) || a - b,
  )[0] ?? null;

/** Das Feld aus `fields`, das der Mitte der ganzen Grenze am nächsten liegt. */
function middleOf(board: Board, fields: readonly number[], border: readonly number[]): number | null {
  const spread = (f: number) => border.reduce((sum, b) => sum + fieldsApart(board, b, f), 0);
  return [...fields].sort((a, b) => spread(a) - spread(b) || a - b)[0] ?? null;
}

/**
 * Große Orte außerhalb des Plans, gesetzt auf das letzte erreichbare Feld in ihrer Richtung.
 * Füllt die schon gewählten Sonderziele `taken` auf.
 */
export function chooseSpecials(
  board: Board,
  settlements: readonly Settlement[],
  allowed: (field: number) => boolean,
  count: number,
  taken: readonly Special[] = [],
): Special[] {
  const size = boardSize(board.cols, board.rows);
  const middle: Point = { x: size.width / 2, y: size.height / 2 };
  const onEdge = (f: number) => board.near[f]!.length < 6;
  const targets = settlements
    .filter((s) => (s.kind === 'city' || s.kind === 'town') && indexAt(board, s.at) < 0)
    .flatMap((s) => {
      // 0 = at the edge of the plan, 1 = one longer side of the plan beyond it.
      const beyond =
        Math.hypot(
          Math.max(0, -s.at.x, s.at.x - size.width),
          Math.max(0, -s.at.y, s.at.y - size.height),
        ) / Math.max(size.width, size.height);
      const field = beyond < 1 ? lastField(board, middle, s.at, allowed) : null;
      if (field === null) return [];
      const value =
        // Am Planrand passt das Ziel am besten, an einer Küste oder Grenze im Plan weniger.
        (importance({ ...s, capital: false }, Infinity) + (s.capital ? 8 : 0) - 70 * beyond) *
        (onEdge(field) ? 1 : 0.5);
      return value > 0 ? [{ name: s.name, field, value }] : [];
    })
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  const chosen = [...taken];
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

/**
 * Macht aus Orten Sonderziele, wenn immer noch welche fehlen, etwa weil die Heimat nur wenige
 * Nachbarländer hat. `keeps` prüft, ob mit der neuen Auswahl genug Orte übrig bleiben.
 */
export function promoteTowns(
  board: Board,
  specials: readonly Special[],
  towns: readonly Spot[],
  keeps: (specials: readonly Special[]) => boolean,
  count: number,
): readonly Special[] {
  let chosen = specials;
  for (const { settlement, field } of towns) {
    if (chosen.length >= count) break;
    if (chosen.some((c) => fieldsApart(board, c.field, field) < specialSpacing(board))) continue;
    const more = [...chosen, { name: settlement.name, field }];
    if (keeps(more)) chosen = more;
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

/** Je Stadtpunkt so viele Felder, damit die Karte ruhig bleibt. */
const FIELDS_PER_DOT = 48;
const DOT_KINDS: readonly SettlementKind[] = ['city', 'town', 'suburb', 'quarter', 'village'];

/**
 * Die wichtigsten Städte, die weder Ort noch Sonderziel geworden sind, abwechselnd aus Heimat und
 * Ausland. Sie halten Abstand, damit ihr Name neben den Punkt passt.
 */
export function chooseDots(
  board: Board,
  domestic: readonly Spot[],
  foreign: readonly Spot[],
  taken: readonly Special[],
  metersPerField: number,
  isFree: (field: number) => boolean,
): Special[] {
  const kinds = metersPerField < CITY_SCALE ? DOT_KINDS : DOT_KINDS.slice(0, 2);
  const names = new Set(taken.map((t) => t.name));
  const chosen: Special[] = [];
  // Nach Stellung statt `importance`: Nachgeladene heimische Städte kämen sonst nie an die Reihe.
  const queues = [domestic, foreign].map((spots) =>
    spots
      .filter((s) => kinds.includes(s.settlement.kind) && isFree(s.field))
      .sort((a, b) => stature(b.settlement) - stature(a.settlement) || b.value - a.value),
  );
  const fits = ({ settlement, field }: Spot) =>
    !names.has(settlement.name) &&
    taken.every((t) => fieldsApart(board, t.field, field) >= 2) &&
    chosen.every((c) => fieldsApart(board, c.field, field) >= 3);
  const most = Math.round(board.size / FIELDS_PER_DOT);
  for (let open = true; open; ) {
    open = false;
    for (const queue of queues) {
      let next = queue.shift();
      while (next && !fits(next)) next = queue.shift();
      if (!next || chosen.length >= most) continue;
      open = true;
      names.add(next.settlement.name);
      chosen.push({ name: next.settlement.name, field: next.field });
    }
  }
  return chosen;
}

export function toPlaces(
  board: Board,
  towns: readonly Spot[],
  specials: readonly Special[],
  dots: readonly Special[],
): Place[] {
  return [
    ...towns.map((t) => ({ kind: 'town' as const, name: t.settlement.name, field: t.field })),
    ...specials.map((s) => ({ kind: 'special' as const, name: s.name, field: s.field })),
    ...dots.map((d) => ({ kind: 'dot' as const, name: d.name, field: d.field })),
  ].map((p, i) => ({ id: `o${i + 1}`, numbers: [], ...p, field: keyOf(board, p.field) }));
}
