/**
 * Hügel nach dem Vorbild des Original-Spielplans: viele kleine und mittlere Gruppen mit Durchlässen.
 * Gewählt werden die Felder, die am stärksten aus ihrer Umgebung herausragen.
 */
import { fieldDistance } from '../../core/hex.ts';
import type { Board } from './board.ts';
import { cellCenter, elevationAt, LAND, type Raster } from './raster.ts';
import type { ElevationGrid } from './types.ts';

/** Größte zusammenhängende Hügelgruppe. */
export const MAX_HILL_GROUP = 15;
/** Umkreis in Feldern, mit dem die Höhe verglichen wird. */
const SURROUNDINGS = 3;
/** Höhenunterschied im Feld je Feldbreite, ab dem eine Landschaft als bergig gilt. */
const ROUGH = 0.03;

export interface Relief {
  /** Mittlere Höhe des Landes je Feld in Metern, `NaN` ohne Land oder Daten. */
  height: Float64Array;
  /** Höhenunterschied im Feld (10.–90. Hundertstel). */
  range: Float64Array;
}

export function measureRelief(board: Board, raster: Raster, grid: ElevationGrid): Relief {
  const samples: number[][] = Array.from({ length: board.size }, () => []);
  for (let i = 0; i < raster.field.length; i++) {
    const field = raster.field[i]!;
    // Jede zweite Zelle in beiden Richtungen reicht: rund 90 Werte je Feld.
    if (field < 0 || i % 2 || Math.floor(i / raster.width) % 2 || raster.water[i] !== LAND) continue;
    const h = elevationAt(grid, cellCenter(raster, i));
    if (!Number.isNaN(h)) samples[field]!.push(h);
  }
  const relief: Relief = {
    height: new Float64Array(board.size).fill(NaN),
    range: new Float64Array(board.size),
  };
  samples.forEach((list, field) => {
    if (list.length === 0) return;
    list.sort((a, b) => a - b);
    const at = (q: number) => list[Math.floor(q * (list.length - 1))]!;
    relief.height[field] = list.reduce((a, b) => a + b, 0) / list.length;
    relief.range[field] = at(0.9) - at(0.1);
  });
  return relief;
}

/** Je Feld, wie sehr es sich als Hügel eignet. Der Wert zählt nur im Vergleich der Felder. */
export function hillScores(board: Board, relief: Relief): Float64Array {
  const fieldOf = (i: number) => ({ col: i % board.cols, row: Math.floor(i / board.cols) });
  const rise = new Float64Array(board.size);
  for (let i = 0; i < board.size; i++) {
    const own = relief.height[i]!;
    if (Number.isNaN(own)) continue;
    const { col, row } = fieldOf(i);
    let sum = 0;
    let weight = 0;
    for (let r = Math.max(0, row - SURROUNDINGS); r <= Math.min(board.rows - 1, row + SURROUNDINGS); r++) {
      for (let c = Math.max(0, col - SURROUNDINGS); c <= Math.min(board.cols - 1, col + SURROUNDINGS); c++) {
        const h = relief.height[r * board.cols + c]!;
        const d = fieldDistance({ col, row }, { col: c, row: r });
        if (d > SURROUNDINGS || Number.isNaN(h)) continue;
        const w = 1 / (1 + d);
        sum += w * h;
        weight += w;
      }
    }
    rise[i] = own - sum / weight;
  }
  const spread = (values: Float64Array) => {
    const list = [...values].filter((_, i) => !Number.isNaN(relief.height[i]!));
    const average = list.reduce((a, b) => a + b, 0) / (list.length || 1);
    return Math.sqrt(list.reduce((s, v) => s + (v - average) ** 2, 0) / (list.length || 1)) || 1;
  };
  const [riseSpread, rangeSpread] = [spread(rise), spread(relief.range)];
  return rise.map((r, i) => (0.6 * r) / riseSpread + (0.4 * relief.range[i]!) / rangeSpread);
}

/** Anteil nach Gelände: In ebenen Gegenden weniger Hügel, im Gebirge etwas mehr. */
export function adjustedShare(share: number, relief: Relief, metersPerField: number): number {
  const slopes = [...relief.range]
    .filter((_, i) => !Number.isNaN(relief.height[i]!))
    .map((r) => r / metersPerField)
    .sort((a, b) => a - b);
  const typical = slopes[Math.floor(slopes.length * 0.75)] ?? 0;
  return share * Math.min(1.15, 0.65 + 0.5 * Math.min(1, typical / ROUGH));
}

/**
 * Vergibt Hügel nach Rang, bis der Anteil erreicht ist. Ein Feld, das eine Gruppe über die
 * Höchstgröße wachsen ließe, bleibt frei: So entstehen Pässe zwischen den Gruppen.
 */
export function chooseHills(
  board: Board,
  scores: Float64Array,
  candidate: (field: number) => boolean,
  share: number,
): Set<number> {
  const land = scores.reduce((list: number[], _, i) => (candidate(i) ? [...list, i] : list), []);
  const wanted = Math.round(land.length * share);
  const ranked = land.sort((a, b) => scores[b]! - scores[a]! || a - b);
  const parent = new Map<number, number>();
  const size = new Map<number, number>();
  const root = (f: number): number => {
    let r = f;
    while (parent.get(r) !== r) r = parent.get(r)!;
    return r;
  };
  for (const field of ranked) {
    if (parent.size >= wanted) break;
    const roots = [...new Set(board.near[field]!.filter((n) => parent.has(n)).map(root))];
    const total = roots.reduce((sum, r) => sum + size.get(r)!, 1);
    if (total > MAX_HILL_GROUP) continue;
    parent.set(field, field);
    size.set(field, total);
    for (const r of roots) parent.set(r, field);
  }
  const hills = new Set(parent.keys());
  // Ein einzelnes freies Feld mitten in den Hügeln wäre eine Falle statt eines Durchlasses.
  for (const field of land) {
    const near = board.near[field]!;
    if (!hills.has(field) && near.length === 6 && near.every((n) => hills.has(n))) hills.add(field);
  }
  return hills;
}
