/**
 * Hills stand where a railway line would take clearly more effort. Whether a field is a hill depends only on
 * its surroundings, never on the excerpt; flat regions may stay entirely without hills.
 *
 * 1. A field qualifies if it has enough height difference or lies clearly above its surroundings.
 * 2. It becomes a hill if even the lowest way through it lies far above the valleys around, or if it stands
 *    out from its direct surroundings. Valley floors stay free as narrow paths.
 * 3. Every field belongs to the summit it rises towards. Where two summits meet, the lower field becomes a
 *    pass. So every group stays at 15 fields at most.
 * 4. The highest pass between two small groups closes again: nobody builds there.
 */
import { fieldDistance, neighbor } from '../../core/hex.ts';
import type { Board } from './board.ts';
import { cellCenter, elevationAt, type Raster } from './raster.ts';
import type { ElevationGrid } from './types.ts';

/** Largest connected group of hills. */
export const MAX_HILL_GROUP = 15;
/** Smallest height difference within a field in metres. */
const FLOOR = 35;
/** Up to this field width in metres `FLOOR` applies, above it the threshold grows. */
const FLOOR_FIELD = 2000;
/** Growth with the field width: 0.5 = four times the width, twice the threshold. */
const GROWTH = 0.5;
/** Gradient from which a railway can only be built with loops and tunnels. */
const GRADE = 0.03;
/** Limits in metres for the climb out of the valley from which a field is always a hill. */
const LEAST_CLIMB = 80;
const MOST_CLIMB = 300;
/** This many fields count as the valleys around: the lowest within a radius of two fields, which has 19. */
const VALLEYS = 6 / 19;
/** Share of the threshold by which a field must rise above its surroundings if it is flat itself. */
const ABOVE = 0.6;
/** How far a field must stand out, in standard deviations of the surroundings. Higher = fewer hills. */
const STAND = 0.25;
/** How strongly the slider for the amount of hills shifts `STAND`, per doubling. */
const STAND_SHIFT = 0.4;
/** Weight of the neighbours in this; smooths the outlines. */
const BLEND = 0.4;
/** Weight of steepness compared with the surroundings. */
const STEEP = 0.5;
/** Radius in fields against which the height is compared. */
const SURROUNDINGS = 3;
/** A hill field may lie at most this many fields below its summit. */
const CLIMB = 4;
/** Weight of the neighbours when smoothing. More gives large groups with wide gaps. */
const SMOOTH = 0.15;

/** Threshold for the height difference in metres: far out, only real mountains still count. */
export const hillThreshold = (metersPerField: number): number =>
  FLOOR * Math.max(1, metersPerField / FLOOR_FIELD) ** GROWTH;

/** Climb out of the valleys around, in metres, that can no longer be managed within one field width. */
export const steepClimb = (metersPerField: number): number =>
  Math.max(LEAST_CLIMB, Math.min(MOST_CLIMB, GRADE * metersPerField));

export interface FieldRelief {
  /** Mean height in metres, sea depths count as 0; `NaN` without data. */
  height: number;
  /** Height difference within the field, 10th to 90th percentile. */
  range: number;
  /** Lowest way through the field: 10th percentile of the heights. */
  floor: number;
  /** At least half lies above sea level. */
  land: boolean;
}

const UNKNOWN: FieldRelief = { height: NaN, range: 0, floor: NaN, land: false };

/** Heights per field of the plan. */
export function measureRelief(board: Board, raster: Raster, grid: ElevationGrid): FieldRelief[] {
  const samples: number[][] = Array.from({ length: board.size }, () => []);
  for (let i = 0; i < raster.field.length; i++) {
    const field = raster.field[i]!;
    // Every second cell in both directions is enough: around 90 values per field.
    if (field < 0 || i % 2 || Math.floor(i / raster.width) % 2) continue;
    const h = elevationAt(grid, cellCenter(raster, i));
    if (!Number.isNaN(h)) samples[field]!.push(Math.max(0, h));
  }
  return samples.map(reliefOf);
}

/** Key figures of a field from measured heights; sea depths must already be 0. */
export function reliefOf(measured: readonly number[]): FieldRelief {
  if (measured.length === 0) return UNKNOWN;
  const heights = Float64Array.from(measured).sort();
  const at = (q: number) => heights[Math.floor(q * (heights.length - 1))]!;
  return {
    height: heights.reduce((a, b) => a + b, 0) / heights.length,
    range: at(0.9) - at(0.1),
    floor: at(0.1),
    land: at(0.5) > 0,
  };
}

/** `density`: 1 = usual, 2 = many hills, below 1 fewer. */
export function hillsOnBoard(
  board: Board,
  relief: readonly FieldRelief[],
  metersPerField: number,
  density = 1,
): Set<number> {
  const map = new HillMap(
    (col, row) =>
      col >= 0 && row >= 0 && col < board.cols && row < board.rows ? relief[row * board.cols + col]! : UNKNOWN,
    () => metersPerField,
    density,
  );
  const hills = new Set<number>();
  for (let f = 0; f < board.size; f++) {
    if (map.isHill(f % board.cols, Math.floor(f / board.cols))) hills.add(f);
  }
  return hills;
}

/** Offsets to all fields within the radius, one set each for even and odd rows. */
const disc = (radius: number) =>
  [0, 1].map((odd) => {
    const list: { dc: number; dr: number; d: number }[] = [];
    for (let dr = -radius; dr <= radius; dr++) {
      for (let dc = -radius - 1; dc <= radius + 1; dc++) {
        const d = fieldDistance({ col: 0, row: odd }, { col: dc, row: odd + dr });
        if (d <= radius) list.push({ dc, dr, d });
      }
    }
    return list;
  });
const NEAR = disc(SURROUNDINGS);
const SUMMIT = disc(CLIMB);
const AROUND = disc(2);

/** A field with its intermediate results; each is only computed when needed and only once. */
interface Cell extends FieldRelief {
  col: number;
  row: number;
  limit: number;
  steep: number;
  climb?: number;
  rise?: number;
  stand?: number;
  chosen?: boolean;
  smooth?: number;
  up?: Cell | null;
  /** Summit, `null` = too far below. */
  peak?: Cell | null;
  members?: Set<Cell>;
  open?: boolean;
  /** Connected open hill fields. */
  group?: Set<Cell>;
  joins?: Set<Cell>[] | null;
  closed?: boolean;
  hill?: boolean;
}

/**
 * Hills on a raster of any size. `reliefAt` and `metersAt` (field width) are asked once per field. If
 * `reliefAt` throws because heights are still missing, `isHill` can simply be repeated later.
 */
export class HillMap {
  readonly #cells = new Map<number, Cell>();
  readonly #reliefAt: (col: number, row: number) => FieldRelief;
  readonly #metersAt: (row: number) => number;
  readonly #density: number;
  readonly #least: number;

  constructor(
    reliefAt: (col: number, row: number) => FieldRelief,
    metersAt: (row: number) => number,
    density = 1,
  ) {
    this.#reliefAt = reliefAt;
    this.#metersAt = metersAt;
    this.#density = density;
    this.#least = STAND - STAND_SHIFT * Math.log2(density);
  }

  isHill(col: number, row: number): boolean {
    const cell = this.#at(col, row);
    if (cell.hill !== undefined) return cell.hill;
    // A free field amid hills would be a trap: the lowest field around opens up.
    const trap = () =>
      this.#near(cell).some((hole) => {
        if (this.#stands(hole)) return false;
        const ring = this.#near(hole);
        return ring.every((c) => this.#stands(c)) && ring.every((c) => c === cell || this.#above(c, cell));
      });
    return (cell.hill = this.#stands(cell) && !trap());
  }

  #at(col: number, row: number): Cell {
    const key = (row + 4096) * 2 ** 26 + col + 4096;
    let cell = this.#cells.get(key);
    if (!cell) {
      const meters = this.#metersAt(row);
      const [limit, steep] = [hillThreshold(meters), steepClimb(meters)].map((m) => m / this.#density) as [number, number];
      cell = { col, row, ...this.#reliefAt(col, row), limit, steep };
      this.#cells.set(key, cell);
    }
    return cell;
  }

  #near = (c: Cell): Cell[] =>
    [0, 1, 2, 3, 4, 5].map((d) => {
      const n = neighbor(c.col, c.row, d);
      return this.#at(n.col, n.row);
    });

  /** How high the lowest way through the field lies above the valleys around. */
  #climb(c: Cell): number {
    if (c.climb !== undefined) return c.climb;
    if (Number.isNaN(c.floor)) return (c.climb = 0);
    const floors = AROUND[c.row & 1]!
      .map(({ dc, dr }) => this.#at(c.col + dc, c.row + dr).floor)
      .filter((floor) => !Number.isNaN(floor))
      .sort((a, b) => a - b);
    const valleys = floors.slice(0, Math.max(1, Math.round(VALLEYS * floors.length)));
    return (c.climb = c.floor - valleys.reduce((a, b) => a + b, 0) / valleys.length);
  }

  /** Height above the surroundings. */
  #rise(c: Cell): number {
    if (c.rise !== undefined) return c.rise;
    let sum = 0;
    let weight = 0;
    for (const { dc, dr, d } of NEAR[c.row & 1]!) {
      const { height } = this.#at(c.col + dc, c.row + dr);
      if (Number.isNaN(height)) continue;
      sum += height / (1 + d);
      weight += 1 / (1 + d);
    }
    return (c.rise = weight && !Number.isNaN(c.height) ? c.height - sum / weight : 0);
  }

  /**
   * How far a field stands out from its surroundings, measured by their own deviation. Steep terrain counts
   * too.
   */
  #stand(c: Cell): number {
    if (c.stand !== undefined) return c.stand;
    let [n, sum, squares, range] = [0, 0, 0, 0];
    for (const { dc, dr } of NEAR[c.row & 1]!) {
      const other = this.#at(c.col + dc, c.row + dr);
      if (!other.land) continue;
      n++;
      sum += other.height;
      squares += other.height ** 2;
      range += other.range;
    }
    if (n === 0) return (c.stand = 0);
    const spread = Math.sqrt(Math.max(1, squares / n - (sum / n) ** 2));
    return (c.stand = (c.height - sum / n) / spread + STEEP * (c.range / (range / n || 1) - 1));
  }

  #chosen(c: Cell): boolean {
    if (c.chosen !== undefined) return c.chosen;
    const eligible = c.land && (c.range >= c.limit || this.#rise(c) >= ABOVE * c.limit);
    if (!eligible) return (c.chosen = false);
    if (this.#climb(c) >= c.steep) return (c.chosen = true);
    // Mountain instead of valley: the field stands out from the surroundings together with its neighbours.
    const near = this.#near(c).filter((n) => n.land);
    const around = near.reduce((s, n) => s + this.#stand(n), 0) / (near.length || 1);
    return (c.chosen = (1 - BLEND) * this.#stand(c) + BLEND * around >= this.#least);
  }

  /** Effort for the railway, smoothed, so that not every bump becomes a summit of its own. */
  #smooth(c: Cell): number {
    if (c.smooth !== undefined) return c.smooth;
    let sum = 0;
    let weight = 0;
    for (const other of [c, ...this.#near(c)]) {
      if (Number.isNaN(other.height)) continue;
      const share = other === c ? 1 : SMOOTH;
      sum += (this.#climb(other) + 0.2 * other.range) * share;
      weight += share;
    }
    return (c.smooth = weight ? sum / weight : 0);
  }

  #above = (a: Cell, b: Cell): boolean => {
    const d = this.#smooth(a) - this.#smooth(b);
    return d > 0 || (d === 0 && (a.row - b.row || a.col - b.col) < 0);
  };

  #up(c: Cell): Cell | null {
    if (c.up !== undefined) return c.up;
    let best: Cell | null = null;
    for (const n of this.#near(c)) if (this.#chosen(n) && this.#above(n, best ?? c)) best = n;
    return (c.up = best);
  }

  #peak(c: Cell): Cell | null {
    if (c.peak !== undefined) return c.peak;
    let top = c;
    for (let i = 0; i < CLIMB; i++) top = this.#up(top) ?? top;
    return (c.peak = this.#up(top) ? null : top);
  }

  /** The highest fields of a summit. The way up always belongs to it, so they are connected. */
  #members(top: Cell): Set<Cell> {
    if (top.members) return top.members;
    const all = SUMMIT[top.row & 1]!
      .map(({ dc, dr }) => this.#at(top.col + dc, top.row + dr))
      .filter((c) => this.#chosen(c) && this.#peak(c) === top)
      .sort((a, b) => (this.#above(a, b) ? -1 : 1));
    return (top.members = new Set(all.slice(0, MAX_HILL_GROUP)));
  }

  #kept(c: Cell): boolean {
    const top = this.#chosen(c) ? this.#peak(c) : null;
    return top !== null && this.#members(top).has(c);
  }

  /** Neighbours that belong to another summit. */
  #beyond = (c: Cell): Cell[] =>
    this.#near(c).filter((n) => this.#kept(n) && this.#peak(n) !== this.#peak(c));

  /** Hill, unless there is a pass to a higher neighbouring summit here. */
  #isOpen(c: Cell): boolean {
    if (c.open !== undefined) return c.open;
    if (!this.#kept(c)) return (c.open = false);
    const first = (x: Cell) => !this.#beyond(x).some((n) => this.#above(n, x));
    // A pass is unnecessary if all fields beyond it have become free themselves.
    const spare = (x: Cell) => !this.#beyond(x).some(first);
    return (c.open = first(c) || (spare(c) && !this.#beyond(c).some((n) => spare(n) && this.#above(n, c))));
  }

  #group(c: Cell): Set<Cell> {
    if (c.group) return c.group;
    const group = new Set([c]);
    for (const member of group) for (const n of this.#near(member)) if (this.#isOpen(n)) group.add(n);
    // Remember the complete group first: heights may be missing on the way.
    for (const member of group) member.group = group;
    return group;
  }

  /** Groups that a free field may connect without them becoming too large together. */
  #joins(c: Cell): Set<Cell>[] | null {
    if (c.joins !== undefined) return c.joins;
    if (!this.#chosen(c) || this.#isOpen(c)) return (c.joins = null);
    const groups = [...new Set(this.#near(c).filter((n) => this.#isOpen(n)).map((n) => this.#group(n)))];
    const total = groups.reduce((sum, group) => sum + group.size, 1);
    return (c.joins = groups.length > 0 && total <= MAX_HILL_GROUP ? groups : null);
  }

  /** Of all the passes of its groups only the highest closes, so each grows at most once. */
  #isClosed(c: Cell): boolean {
    if (c.closed !== undefined) return c.closed;
    const groups = this.#joins(c);
    const rivals = [c, ...(groups ?? []).flatMap((group) => [...group])].flatMap(this.#near);
    return (c.closed = groups !== null && !rivals.some((n) => n !== c && this.#joins(n) && this.#above(n, c)));
  }

  #stands = (c: Cell): boolean => this.#isOpen(c) || this.#isClosed(c);
}
