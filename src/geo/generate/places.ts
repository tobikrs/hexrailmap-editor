/** Select places and special destinations and put them on fields. */
import { boardSize, distance, fieldDistance, HEX_MM, type Point } from '../../core/hex.ts';
import type { Place } from '../../core/plan.ts';
import { indexAt, keyOf, type Board } from './board.ts';
import type { Settlement, SettlementKind } from './types.ts';
import type { Coast } from './water.ts';

/** Field width in metres below which city districts count as places. */
export const CITY_SCALE = 2500;
/**
 * Minimum spacing in fields and number of the most important places to choose from (a multiple of the wanted
 * number), tried in turn. Rather a little tighter than with insignificant places.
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

/** Minimum spacing around island places on a ferry. */
const ISLAND_SPACING = 2;

/** Island size in fields up to which a place may also move to a field two away. */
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
 * Deduction for places loaded afterwards: they only fill up. The main zoom level shows the most important
 * places per area, otherwise large cities from conurbations would crowd out Passau, for instance.
 */
const ADDED_PENALTY = 32;

/** Importance of a place, 0 = out of the question. */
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
 * Assigns each place in the plan an allowed field. If its field lies in water or abroad, it moves to a
 * neighbouring field of the same landmass. Small islands consist of a single field, there the way may be a
 * little longer.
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
 * Selects by importance with minimum spacing. `required` (such as island places on a ferry) comes first and
 * may stand closer, `specials` keep their fields and names free. An island place keeps a more important place
 * only `ISLAND_SPACING` away, otherwise a tiny island in the harbour would crowd out Helsinki, for instance.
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

/** Lead in `stature` from which the first town clearly stands out and gets three numbers. */
const TRIPLE_LEAD = 4;

/**
 * Standing of a town by rank, capital and kind only. Unlike `importance` without the detail level: that also
 * separates places between which the map data make no difference.
 */
export function stature({ kind, rank, capital }: Settlement): number {
  const base = kind === 'city' ? 0 : kind === 'town' ? -10 : -20;
  return base + (capital ? 3 : 0) - Math.min(rank, 20);
}

export interface NumberedSpot extends Spot {
  /** Count of numbers the place gets. */
  count: number;
}

/**
 * Distributes `numbers` numbers over the selected places. Only large cities and capitals qualify for several,
 * and only down to the point where the standing drops most: towns of equal rank are treated equally. The
 * places chosen last are dropped to make room for the additional numbers.
 */
export function shareNumbers(towns: readonly Spot[], numbers: number): NumberedSpot[] {
  const ranked = [...towns].sort((a, b) => stature(b.settlement) - stature(a.settlement));
  const value = (i: number) => (ranked[i] ? stature(ranked[i].settlement) : -Infinity);
  const big = ranked.findIndex(({ settlement: s }) => s.kind !== 'city' && !s.capital);
  const cities = big < 0 ? ranked.length : big;

  const triple = numbers >= 24 && cities > 0 && ranked.length > 1 && value(0) - value(1) >= TRIPLE_LEAD;
  // Up to one city in nine numbers gets two: 4 with 36, 7 with 64.
  const doubles = Math.floor(numbers / 9);
  // Cut after the town with the largest gap to the next, on a tie the later one.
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

/** Minimum spacing of the special destinations, so that they spread around the plan. */
const specialSpacing = (board: Board) => Math.max(3, Math.round((board.cols + board.rows) / 9));

/**
 * Where a special destination at the border leads to. `at` is the position of the town, without it the
 * country is meant.
 */
export interface Goal {
  name: string;
  at: Point | null;
}

/**
 * Neighbouring countries as special destinations, one at each shared border: in its middle or, if `goalOf`
 * names a town, as close to that as possible. The first is the one with the longest border. If there are more
 * than `count`, what counts above all is the distance to those already chosen, so that they spread around the
 * plan, plus the length of the border.
 * `keepClear` are fields of important places that should not be crowded out if possible.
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

/** The field from `fields` that lies closest to the middle of the whole border. */
function middleOf(board: Board, fields: readonly number[], border: readonly number[]): number | null {
  const spread = (f: number) => border.reduce((sum, b) => sum + fieldsApart(board, b, f), 0);
  return [...fields].sort((a, b) => spread(a) - spread(b) || a - b)[0] ?? null;
}

/**
 * Large places outside the plan, put on the last reachable field in their direction.
 * Tops up the special destinations `taken` that are already chosen.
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
        // At the plan edge the destination fits best, at a coast or border inside the plan less so.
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

/** Tops up missing special destinations with places from the plan, harbour places first. */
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
 * Turns places into special destinations if some are still missing, for instance because the home has only
 * few neighbouring countries. `keeps` checks whether enough places remain with the new selection.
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

/**
 * Last allowed field on the straight line from the centre to the destination, with some leeway to the side.
 */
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

/** This many fields per town dot, so that the map stays calm. */
const FIELDS_PER_DOT = 48;
const DOT_KINDS: readonly SettlementKind[] = ['city', 'town', 'suburb', 'quarter', 'village'];

/**
 * The most important towns that have become neither place nor special destination, alternately from home and
 * abroad. They keep their distance, so that their name fits next to the dot.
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
  // By standing instead of `importance`: domestic towns loaded afterwards would otherwise never get a turn.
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
