/**
 * Hügel stehen dort, wo eine Bahnstrecke deutlich mehr Aufwand wäre. Ob ein Feld Hügel ist, hängt nur
 * von seiner Umgebung ab, nie vom Ausschnitt; flache Gegenden dürfen ganz ohne Hügel bleiben.
 *
 * 1. In Frage kommt ein Feld mit genug Höhenunterschied oder deutlich über seiner Umgebung.
 * 2. Hügel wird es, wenn selbst der tiefste Weg hindurch weit über den Tälern ringsum liegt oder wenn
 *    es aus seiner direkten Umgebung herausragt. Talböden bleiben als schmale Wege frei.
 * 3. Jedes Feld gehört zu dem Gipfel, zu dem es ansteigt. Wo zwei Gipfel aneinanderstoßen, wird das
 *    niedrigere Feld zum Pass. So bleibt jede Gruppe bei höchstens 15 Feldern.
 * 4. Der höchste Pass zwischen zwei kleinen Gruppen schließt sich wieder: Dort baut niemand.
 */
import { fieldDistance, neighbor } from '../../core/hex.ts';
import type { Board } from './board.ts';
import { cellCenter, elevationAt, type Raster } from './raster.ts';
import type { ElevationGrid } from './types.ts';

/** Größte zusammenhängende Hügelgruppe. */
export const MAX_HILL_GROUP = 15;
/** Kleinster Höhenunterschied im Feld in Metern. */
const FLOOR = 35;
/** Bis zu dieser Feldbreite in Metern gilt `FLOOR`, darüber wächst die Schwelle. */
const FLOOR_FIELD = 2000;
/** Wachstum mit der Feldbreite: 0,5 = vierfache Breite, doppelte Schwelle. */
const GROWTH = 0.5;
/** Steigung, ab der sich eine Bahn nur noch mit Schleifen und Tunneln bauen lässt. */
const GRADE = 0.03;
/** Grenzen in Metern für den Anstieg aus dem Tal, ab dem ein Feld immer Hügel ist. */
const LEAST_CLIMB = 80;
const MOST_CLIMB = 300;
/** So viele Felder zählen als Täler ringsum: die tiefsten im Umkreis von zwei Feldern, das sind 19. */
const VALLEYS = 6 / 19;
/** Anteil der Schwelle, um den ein Feld seine Umgebung überragen muss, wenn es selbst eben ist. */
const ABOVE = 0.6;
/** So weit muss ein Feld herausragen, in Streuungen der Umgebung. Höher = weniger Hügel. */
const STAND = 0.25;
/** Wie stark der Regler für die Hügelmenge `STAND` verschiebt, je Verdopplung. */
const STAND_SHIFT = 0.4;
/** Gewicht der Nachbarn dabei; glättet die Umrisse. */
const BLEND = 0.4;
/** Gewicht der Steilheit im Vergleich zur Umgebung. */
const STEEP = 0.5;
/** Umkreis in Feldern, mit dem die Höhe verglichen wird. */
const SURROUNDINGS = 3;
/** So viele Felder darf ein Hügelfeld höchstens unter seinem Gipfel liegen. */
const CLIMB = 4;
/** Gewicht der Nachbarn beim Glätten. Mehr ergibt große Gruppen mit breiten Lücken. */
const SMOOTH = 0.15;

/** Schwelle für den Höhenunterschied in Metern: Weit draußen zählt nur noch echtes Gebirge. */
export const hillThreshold = (metersPerField: number): number =>
  FLOOR * Math.max(1, metersPerField / FLOOR_FIELD) ** GROWTH;

/** Anstieg aus den Tälern ringsum in Metern, der auf einer Feldbreite nicht mehr zu schaffen ist. */
export const steepClimb = (metersPerField: number): number =>
  Math.max(LEAST_CLIMB, Math.min(MOST_CLIMB, GRADE * metersPerField));

export interface FieldRelief {
  /** Mittlere Höhe in Metern, Meerestiefen zählen als 0; `NaN` ohne Daten. */
  height: number;
  /** Höhenunterschied im Feld, 10. bis 90. Hundertstel. */
  range: number;
  /** Tiefster Weg durch das Feld: 10. Hundertstel der Höhen. */
  floor: number;
  /** Mindestens die Hälfte liegt über dem Meeresspiegel. */
  land: boolean;
}

const UNKNOWN: FieldRelief = { height: NaN, range: 0, floor: NaN, land: false };

/** Höhen je Feld des Plans. */
export function measureRelief(board: Board, raster: Raster, grid: ElevationGrid): FieldRelief[] {
  const samples: number[][] = Array.from({ length: board.size }, () => []);
  for (let i = 0; i < raster.field.length; i++) {
    const field = raster.field[i]!;
    // Jede zweite Zelle in beiden Richtungen reicht: rund 90 Werte je Feld.
    if (field < 0 || i % 2 || Math.floor(i / raster.width) % 2) continue;
    const h = elevationAt(grid, cellCenter(raster, i));
    if (!Number.isNaN(h)) samples[field]!.push(Math.max(0, h));
  }
  return samples.map(reliefOf);
}

/** Kennzahlen eines Felds aus gemessenen Höhen; Meerestiefen müssen schon 0 sein. */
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

/** `density`: 1 = üblich, 2 = viele Hügel, unter 1 weniger. */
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

/** Abstände zu allen Feldern im Umkreis, je für gerade und ungerade Reihen. */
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

/** Ein Feld mit seinen Zwischenergebnissen; jedes wird erst bei Bedarf und nur einmal berechnet. */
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
  /** Gipfel, `null` = zu weit darunter. */
  peak?: Cell | null;
  members?: Set<Cell>;
  open?: boolean;
  /** Zusammenhängende offene Hügelfelder. */
  group?: Set<Cell>;
  joins?: Set<Cell>[] | null;
  closed?: boolean;
  hill?: boolean;
}

/**
 * Hügel auf einem beliebig großen Raster. `reliefAt` und `metersAt` (Feldbreite) werden je Feld einmal
 * gefragt. Wirft `reliefAt`, weil Höhen noch fehlen, lässt sich `isHill` später einfach wiederholen.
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
    // Ein freies Feld mitten in Hügeln wäre eine Falle: Das niedrigste Feld ringsum macht auf.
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

  /** Wie hoch der tiefste Weg durch das Feld über den Tälern ringsum liegt. */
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

  /** Höhe über der Umgebung. */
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

  /** Wie weit ein Feld aus seiner Umgebung ragt, gemessen an deren eigener Streuung. Steiles Gelände zählt mit. */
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
    // Berg statt Tal: Das Feld ragt samt seinen Nachbarn aus der Umgebung heraus.
    const near = this.#near(c).filter((n) => n.land);
    const around = near.reduce((s, n) => s + this.#stand(n), 0) / (near.length || 1);
    return (c.chosen = (1 - BLEND) * this.#stand(c) + BLEND * around >= this.#least);
  }

  /** Aufwand für die Bahn, geglättet, damit nicht jede Unebenheit ein eigener Gipfel wird. */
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

  /** Die höchsten Felder eines Gipfels. Der Weg nach oben gehört immer dazu, also hängen sie zusammen. */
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

  /** Nachbarn, die zu einem anderen Gipfel gehören. */
  #beyond = (c: Cell): Cell[] =>
    this.#near(c).filter((n) => this.#kept(n) && this.#peak(n) !== this.#peak(c));

  /** Hügel, sofern hier kein Pass zu einem höheren Nachbargipfel liegt. */
  #isOpen(c: Cell): boolean {
    if (c.open !== undefined) return c.open;
    if (!this.#kept(c)) return (c.open = false);
    const first = (x: Cell) => !this.#beyond(x).some((n) => this.#above(n, x));
    // Ein Pass ist unnötig, wenn alle Felder jenseits selbst frei geworden sind.
    const spare = (x: Cell) => !this.#beyond(x).some(first);
    return (c.open = first(c) || (spare(c) && !this.#beyond(c).some((n) => spare(n) && this.#above(n, c))));
  }

  #group(c: Cell): Set<Cell> {
    if (c.group) return c.group;
    const group = new Set([c]);
    for (const member of group) for (const n of this.#near(member)) if (this.#isOpen(n)) group.add(n);
    // Erst die vollständige Gruppe merken: Unterwegs können Höhen fehlen.
    for (const member of group) member.group = group;
    return group;
  }

  /** Gruppen, die ein freies Feld verbinden dürfte, ohne dass sie zusammen zu groß werden. */
  #joins(c: Cell): Set<Cell>[] | null {
    if (c.joins !== undefined) return c.joins;
    if (!this.#chosen(c) || this.#isOpen(c)) return (c.joins = null);
    const groups = [...new Set(this.#near(c).filter((n) => this.#isOpen(n)).map((n) => this.#group(n)))];
    const total = groups.reduce((sum, group) => sum + group.size, 1);
    return (c.joins = groups.length > 0 && total <= MAX_HILL_GROUP ? groups : null);
  }

  /** Von allen Pässen seiner Gruppen schließt sich nur der höchste, so wächst jede höchstens einmal. */
  #isClosed(c: Cell): boolean {
    if (c.closed !== undefined) return c.closed;
    const groups = this.#joins(c);
    const rivals = [c, ...(groups ?? []).flatMap((group) => [...group])].flatMap(this.#near);
    return (c.closed = groups !== null && !rivals.some((n) => n !== c && this.#joins(n) && this.#above(n, c)));
  }

  #stands = (c: Cell): boolean => this.#isOpen(c) || this.#isClosed(c);
}
