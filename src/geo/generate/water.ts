/**
 * Water and land per field. The starting point is the area share (water from a half up); then there is
 * weighing up, so that islands, straits, land bridges and lakes remain recognisable.
 */
import { fieldKey, shortestPath, type Field, type Point } from '../../core/hex.ts';
import type { Terrain } from '../../core/plan.ts';
import { groupFields, keyOf, type Board } from './board.ts';
import {
  CELL,
  cellAt,
  components,
  LAKE,
  LAND,
  OCEAN,
  rasterOfFields,
  RIVER,
  sharesByField,
  type Components,
  type Raster,
} from './raster.ts';

/** Penalty if fields of two separate landmasses touch. */
const TOUCH_PENALTY = 0.35;
/** From this area (in fields) an island gets a field in any case. */
const MIN_ISLAND = 0.3;
/** Smaller islands only when free in the water, and at most this many. */
const MIN_ISLET = 0.12;
const MIN_INHABITED = 0.015;
const MAX_ISLETS = 6;
const MIN_LAKE = 0.45;
/** Shorter river widenings stay land; there the river runs on the edges. */
export const MIN_RIVER_WATER = 4;
/** Lakes of up to this many fields become part of the sea if they border it. */
export const MAX_LAGOON = 2;

const WATER = -1;

export interface Coast {
  terrain: Terrain[];
  /** Landmass per field (number from `land`), -1 for water. */
  landOf: Int32Array;
  /** Landmasses in the fine raster; rivers do not separate. */
  land: Components;
  /** Real landmass at a point or at most `reach` mm beside it, -1 in open water. */
  massAt: (p: Point, reach?: number) => number;
  /** Water share per field according to the data. */
  waterShare: Float64Array;
}

/** This far (mm) a harbour or place may lie off the real coast. */
const OFFSHORE = 2.4;

function massAt(raster: Raster, land: Components, p: Point, offshore: number): number {
  const cell = cellAt(raster, p);
  if (cell < 0) return -1;
  const reach = Math.ceil(offshore / CELL);
  let mass = -1;
  let least = offshore / CELL;
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      const found = land.of[cell + dy * raster.width + dx] ?? -1;
      const d = Math.hypot(dx, dy);
      if (found >= 0 && d < least) [mass, least] = [found, d];
    }
  }
  return mass;
}

/** A field of a fixed coast, also next to the plan. */
export interface CoastField extends Field {
  ground: 'land' | 'sea' | 'lake';
}

/**
 * Takes over a fixed coast unchanged. The raster follows it, so that harbours, ferries, places and the map
 * rim match it too. Next to the plan a margin of two fields is needed.
 */
export function keepCoast(board: Board, fields: readonly CoastField[]): { raster: Raster; coast: Coast } {
  const codes = { land: LAND, sea: OCEAN, lake: LAKE } as const;
  const known = new Map(fields.map(({ col, row, ground }) => [fieldKey(col, row), ground]));
  const raster = rasterOfFields(board.cols, board.rows, ({ col, row }) => codes[known.get(fieldKey(col, row)) ?? 'land']);
  const land = components(raster, (i) => raster.water[i] === LAND);
  const terrain = board.center.map((_, f): Terrain => known.get(keyOf(board, f)) ?? 'land');
  return {
    raster,
    coast: {
      terrain,
      land,
      landOf: Int32Array.from(terrain, (t, f) => (t === 'land' ? land.of[cellAt(raster, board.center[f]!)]! : WATER)),
      waterShare: Float64Array.from(terrain, (t) => (t === 'land' ? 0 : 1)),
      massAt: (p, reach = OFFSHORE) => massAt(raster, land, p, reach),
    },
  };
}

/**
 * `settled`: raster cells with settlements. Inhabited islands are kept even when tiny.
 * `riversInland`: wide rivers are always inland water, even if they pass into the sea within the excerpt.
 */
export function shapeCoast(board: Board, raster: Raster, settled: readonly number[] = [], riversInland = false): Coast {
  const { water } = raster;
  const land = components(raster, (i) => water[i] === LAND || water[i] === RIVER);
  const kinds = sharesByField(raster, board.size, (i) => water[i]!);
  const landShares = sharesByField(raster, board.size, (i) => (water[i] === LAND ? land.of[i]! : -1));
  const waterShare = Float64Array.from(kinds, (k) => 1 - (k.get(LAND) ?? 0));
  const landIn = (field: number, mass: number) => landShares[field]!.get(mass) ?? 0;

  const label = new Int32Array(board.size);
  const fixed = new Set<number>();

  const ownCost = (field: number, mass: number) =>
    mass === WATER
      ? 1 - waterShare[field]!
      : waterShare[field]! + 0.5 * (1 - waterShare[field]! - landIn(field, mass));
  const touching = (field: number, mass: number) =>
    mass === WATER
      ? 0
      : board.near[field]!.filter((n) => label[n] !== WATER && label[n] !== mass).length;

  const settle = (penalty: number) => {
    for (let round = 0; round < 20; round++) {
      let changed = false;
      for (let field = 0; field < board.size; field++) {
        if (fixed.has(field)) continue;
        const options = [WATER, ...landShares[field]!.keys()].sort((a, b) => a - b);
        let best = label[field]!;
        let least = Infinity;
        for (const mass of new Set(options)) {
          const cost = ownCost(field, mass) + penalty * touching(field, mass);
          if (cost < least - 1e-9) [best, least] = [mass, cost];
        }
        if (best !== label[field]) {
          label[field] = best;
          changed = true;
        }
      }
      if (!changed) break;
    }
  };
  settle(0);
  settle(TOUCH_PENALTY);

  // Islands that have no field yet.
  const fieldsOf = new Map<number, number[]>();
  landShares.forEach((shares, field) => {
    for (const mass of shares.keys()) {
      if (mass === WATER) continue;
      const list = fieldsOf.get(mass);
      if (list) list.push(field);
      else fieldsOf.set(mass, [field]);
    }
  });
  const present = () => new Set(label);
  let islets = 0;
  const inhabited = new Set(settled.map((cell) => land.of[cell]!));
  for (const mass of [...fieldsOf.keys()].sort((a, b) => land.area[b]! - land.area[a]!)) {
    const area = land.area[mass]!;
    if (area < (inhabited.has(mass) ? MIN_INHABITED : MIN_ISLET) || present().has(mass)) continue;
    const ranked = fieldsOf
      .get(mass)!
      .filter((f) => label[f] === WATER && !fixed.has(f))
      .map((field) => ({
        field,
        cost: ownCost(field, mass) + TOUCH_PENALTY * touching(field, mass),
      }))
      .sort((a, b) => a.cost - b.cost || a.field - b.field);
    const best = ranked.find(({ field }) => area >= MIN_ISLAND || touching(field, mass) === 0)?.field;
    if (best === undefined || (area < MIN_ISLAND && ++islets > MAX_ISLETS)) continue;
    label[best] = mass;
    fixed.add(best);
    // Keep a narrow strait to the neighbouring country open where there is much water there anyway.
    for (const n of board.near[best]!) {
      if (label[n] !== WATER && label[n] !== mass && waterShare[n]! >= 0.3 && !fixed.has(n)) {
        label[n] = WATER;
        fixed.add(n);
      }
    }
  }
  settle(TOUCH_PENALTY);

  // Land bridges: parts of the same landmass that are separated only in the coarse grid.
  for (const mass of present()) {
    if (mass === WATER) continue;
    connect(board, (f) => label[f] === mass, {
      through: (f) => label[f] === WATER && landIn(f, mass) > 0.1,
      cost: (f) => waterShare[f]!,
      limit: 1.5,
      minSize: 1,
      set: (f) => (label[f] = mass),
    });
  }

  // Straits and bays: parts of the sea that are connected in reality.
  const seas = components(raster, (i) => water[i] === OCEAN || water[i] === RIVER);
  const seaShares = sharesByField(raster, board.size, (i) => seas.of[i]!);
  const seaIn = (field: number, sea: number) => seaShares[field]!.get(sea) ?? 0;
  const seaOf = seaShares.map((shares) => {
    let best = -1;
    let most = 0;
    for (const [sea, share] of shares) if (sea >= 0 && share > most) [best, most] = [sea, share];
    return best;
  });
  for (const sea of new Set(seaOf)) {
    if (sea < 0) continue;
    connect(board, (f) => label[f] === WATER && seaOf[f] === sea, {
      through: (f) => label[f] !== WATER && seaIn(f, sea) > 0.12 && !fixed.has(f),
      cost: (f) => 1 - waterShare[f]!,
      limit: 1.3,
      minSize: 1,
      set: (f) => (label[f] = WATER),
    });
  }

  keepLakes(board, raster, label, fixed);

  const terrain = waterTerrain(board, kinds, label, riversInland);
  // Withdrawn river widenings belong to the largest landmass of the field.
  terrain.forEach((t, field) => {
    if (t !== 'land' || label[field] !== WATER) return;
    const [mass] = [...landShares[field]!]
      .filter(([m]) => m >= 0)
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])[0] ?? [WATER];
    label[field] = mass;
  });
  return {
    terrain,
    landOf: label,
    land,
    waterShare,
    massAt: (p, reach = OFFSHORE) => massAt(raster, land, p, reach),
  };
}

interface Bridge {
  through: (field: number) => boolean;
  cost: (field: number) => number;
  /** Highest sum of the costs of a cut-through. */
  limit: number;
  /** Smaller groups stay separate. */
  minSize: number;
  set: (field: number) => void;
}

/** Connects separate groups with the largest one each via the cheapest intermediate fields. */
function connect(board: Board, member: (field: number) => boolean, bridge: Bridge): void {
  const { groups } = groupFields(board, member);
  groups.sort((a, b) => b.length - a.length || a[0]! - b[0]!);
  const main = new Set((groups[0] ?? []).map(String));
  for (const group of groups.slice(1)) {
    if (group.length < bridge.minSize) continue;
    const own = new Set(group.map(String));
    const cost = (_: string, to: string) =>
      own.has(to) || main.has(to) ? 0.001 : 0.05 + bridge.cost(Number(to));
    const path = shortestPath(
      String(group[0]),
      (f) => main.has(f),
      (f) =>
        board.near[Number(f)]!
          .filter((n) => own.has(String(n)) || main.has(String(n)) || bridge.through(n))
          .map(String),
      cost,
    );
    const gap = path?.filter((f) => !own.has(f) && !main.has(f)) ?? [];
    if (!path || gap.reduce((sum, f) => sum + bridge.cost(Number(f)), 0) > bridge.limit) continue;
    for (const f of gap) bridge.set(Number(f));
    for (const f of [...gap, ...own]) main.add(f);
  }
}

/** Every notable lake gets fields, altogether about as many as match its area. */
function keepLakes(board: Board, raster: Raster, label: Int32Array, fixed: Set<number>): void {
  const lakes = components(raster, (i) => raster.water[i] === LAKE);
  const shares = sharesByField(raster, board.size, (i) => lakes.of[i]!);
  const inside = new Float64Array(lakes.area.length);
  const candidates = new Map<number, { field: number; share: number }[]>();
  shares.forEach((list, field) => {
    for (const [lake, share] of list) {
      if (lake < 0) continue;
      inside[lake]! += share;
      const entry = candidates.get(lake);
      if (entry) entry.push({ field, share });
      else candidates.set(lake, [{ field, share }]);
    }
  });
  for (const [lake, fields] of candidates) {
    if (inside[lake]! < MIN_LAKE) continue;
    fields.sort((a, b) => b.share - a.share || a.field - b.field);
    const own = new Set(fields.filter((f) => label[f.field] === WATER && f.share > 0.3).map((f) => f.field));
    const wanted = Math.max(1, Math.round(inside[lake]! * 0.85));
    for (let grown = true; grown && own.size < wanted; ) {
      grown = false;
      for (const { field, share } of fields) {
        if (label[field] === WATER || fixed.has(field)) continue;
        if (share < (own.size === 0 ? 0.2 : 0.33)) break;
        if (own.size > 0 && !board.near[field]!.some((n) => own.has(n))) continue;
        label[field] = WATER;
        own.add(field);
        grown = true;
        break;
      }
    }
  }
}

/** Sea or lake per water field. Wide rivers belong to the body of water they pass into. */
function waterTerrain(
  board: Board,
  kinds: readonly Map<number, number>[],
  label: Int32Array,
  riversInland: boolean,
): Terrain[] {
  const kind = kinds.map((k, field) => {
    if (label[field] !== WATER) return LAND;
    return [OCEAN, LAKE, RIVER].reduce((a, b) => ((k.get(b) ?? 0) > (k.get(a) ?? 0) ? b : a));
  });
  const { groups } = groupFields(board, (f) => kind[f] === RIVER);
  const terrain = kind.map((k): Terrain => (k === LAND ? 'land' : k === OCEAN ? 'sea' : 'lake'));
  for (const group of groups) {
    const around = group.flatMap((f) => board.near[f]!);
    const sea = around.some((n) => kind[n] === OCEAN);
    const lake = around.some((n) => kind[n] === LAKE);
    const keep = sea || lake || group.length >= MIN_RIVER_WATER;
    for (const f of group) terrain[f] = !keep ? 'land' : sea && !riversInland ? 'sea' : 'lake';
  }
  // Small lagoons right by the sea would look like a mistake as a single lake field.
  for (const group of groupFields(board, (f) => terrain[f] === 'lake').groups) {
    if (group.length > MAX_LAGOON) continue;
    if (group.some((f) => board.near[f]!.some((n) => terrain[n] === 'sea'))) {
      for (const f of group) terrain[f] = 'sea';
    }
  }
  return terrain;
}
