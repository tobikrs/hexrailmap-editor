/**
 * Wasser und Land je Feld. Ausgangspunkt ist der Flächenanteil (ab der Hälfte Wasser); danach wird
 * abgewogen, damit Inseln, Meerengen, Landbrücken und Seen erkennbar bleiben.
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

/** Nachteil, wenn Felder zweier getrennter Landmassen aneinanderstoßen. */
const TOUCH_PENALTY = 0.35;
/** Ab dieser Fläche (in Feldern) bekommt eine Insel auf jeden Fall ein Feld. */
const MIN_ISLAND = 0.3;
/** Kleinere Inseln nur frei im Wasser und höchstens so viele. */
const MIN_ISLET = 0.12;
const MIN_INHABITED = 0.015;
const MAX_ISLETS = 6;
const MIN_LAKE = 0.45;
/** Kürzere Flussaufweitungen bleiben Land; dort läuft der Fluss auf den Kanten. */
export const MIN_RIVER_WATER = 4;
/** Seen bis zu so vielen Feldern werden Teil des Meeres, wenn sie daran grenzen. */
export const MAX_LAGOON = 2;

const WATER = -1;

export interface Coast {
  terrain: Terrain[];
  /** Landmasse je Feld (Nummer aus `land`), -1 für Wasser. */
  landOf: Int32Array;
  /** Landmassen im feinen Raster; Flüsse trennen nicht. */
  land: Components;
  /** Wirkliche Landmasse an einem Punkt oder höchstens `reach` mm daneben, -1 im offenen Wasser. */
  massAt: (p: Point, reach?: number) => number;
  /** Wasseranteil je Feld laut Daten. */
  waterShare: Float64Array;
}

/** So weit (mm) darf ein Hafen oder Ort vor der echten Küste liegen. */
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

/** Ein Feld einer feststehenden Küste, auch neben dem Plan. */
export interface CoastField extends Field {
  ground: 'land' | 'sea' | 'lake';
}

/**
 * Übernimmt eine feststehende Küste unverändert. Das Raster folgt ihr, damit auch Häfen, Fähren,
 * Orte und der Kartenrand dazu passen. Neben dem Plan sind zwei Felder Umkreis nötig.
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
 * `settled`: Rasterzellen mit Ortschaften. Bewohnte Inseln bleiben auch winzig klein erhalten.
 * `riversInland`: Breite Flüsse sind immer Binnenwasser, auch wenn sie im Ausschnitt ins Meer übergehen.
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

  // Inseln, die noch kein Feld haben.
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
    // Schmale Meerenge zum Nachbarland freihalten, wo dort ohnehin viel Wasser ist.
    for (const n of board.near[best]!) {
      if (label[n] !== WATER && label[n] !== mass && waterShare[n]! >= 0.3 && !fixed.has(n)) {
        label[n] = WATER;
        fixed.add(n);
      }
    }
  }
  settle(TOUCH_PENALTY);

  // Landbrücken: Teile derselben Landmasse, die nur im groben Raster getrennt sind.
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

  // Meerengen und Buchten: Meeresteile, die in Wirklichkeit zusammenhängen.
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
  // Zurückgenommene Flussaufweitungen gehören zur größten Landmasse des Feldes.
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
  /** Höchste Summe der Kosten eines Durchstichs. */
  limit: number;
  /** Kleinere Gruppen bleiben getrennt. */
  minSize: number;
  set: (field: number) => void;
}

/** Verbindet getrennte Gruppen mit der jeweils größten über die günstigsten Zwischenfelder. */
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

/** Jeder nennenswerte See bekommt Felder, zusammen etwa so viele, wie seiner Fläche entspricht. */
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

/** Meer oder See je Wasserfeld. Breite Flüsse gehören zu dem Gewässer, in das sie übergehen. */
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
  // Kleine Lagunen direkt am Meer sähen als einzelnes Seefeld wie ein Fehler aus.
  for (const group of groupFields(board, (f) => terrain[f] === 'lake').groups) {
    if (group.length > MAX_LAGOON) continue;
    if (group.some((f) => board.near[f]!.some((n) => terrain[n] === 'sea'))) {
      for (const f of group) terrain[f] = 'sea';
    }
  }
  return terrain;
}
