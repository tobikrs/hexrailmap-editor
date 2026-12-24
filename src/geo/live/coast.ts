/**
 * Coast when zoomed far out: land takes precedence over sea. What is connected over land stays together,
 * separate landmasses stay separate. Every field depends only on zoom level and location, never on the
 * excerpt: all steps query fixed neighbourhoods in the world grid.
 *
 * 1. Basic rule: a field is land if enough of it lies above water (`landFrom`).
 * 2. Tips: if a peninsula reaches more than one field beyond the base land, its end counts too.
 * 3. Bridges: base land and tips that are connected over land are connected on the way with the least water.
 *    The choice is as for a network with the shortest lines: a connection is only dropped if a better one
 *    within the radius connects the same parts.
 * 4. Islands and countries without a field get their best one, if possible without touching foreign land.
 * 5. Straits: where separate landmasses touch, the weaker field becomes sea again, unless it is a bridge,
 *    tip, island or holds its land together.
 */
import { fieldAt, fieldDistance, HEX_MM, HEX_RADIUS, neighbors } from '../../core/hex.ts';
import type { Projection } from '../mercator.ts';
import { fillArea, type Lands } from './lands.ts';

/**
 * From this field width (km at 50° latitude) this coast applies; below it the map tiles are more accurate.
 */
export const COAST_FROM = 9;
/** Up to `NEAR_KM` half land is enough as before, from `FAR_KM` the share `FAR_LAND`. */
const NEAR_KM = 20;
const FAR_KM = 60;
const FAR_LAND = 0.42;
/** Radius in fields within which a better connection is searched. */
const AROUND = 6;
/** Longest bridge from land to land, in steps. */
const LONGEST = 8;
/** Smallest land share of a tip. */
const TIP = 0.2;
/**
 * From this area in fields an island gets a field; smaller ones from `FREE_ISLAND` only when free in the sea,
 * otherwise Funen, for instance, would grow together with Jutland and Zealand.
 */
const ISLAND = 0.6;
const FREE_ISLAND = 0.2;
/** Larger landmasses always have base land. */
const LARGE = 12;
/** From this area in fields no land is missing. */
export const COUNTRY = 0.25;
/** This many steps over land still count as “connected here”. */
const TOGETHER = 4;
/** Penalty per foreign neighbouring field when choosing the island field. */
const TOUCH = 0.35;

/** Smallest land share for base land. */
export function landFrom(km: number): number {
  const t = Math.log(km / NEAR_KM) / Math.log(FAR_KM / NEAR_KM);
  return 0.5 + (FAR_LAND - 0.5) * Math.max(0, Math.min(1, t));
}

/** Fields per computing block; even, so that every block has equally shifted rows. */
const SIZE = 16;
const [WIDTH, HEIGHT] = [SIZE * HEX_MM, SIZE * 1.5 * HEX_RADIUS];
/** Sample points: around 0.3 mm apart, 1,386 per field. */
const [PER_WIDTH, PER_HEIGHT] = [640, 554];
const [DX, DY] = [WIDTH / PER_WIDTH, HEIGHT / PER_HEIGHT];
/** Margin in sample points, so that the neighbouring fields are fully included. */
const PAD = 64;
const [GW, GH] = [PER_WIDTH + 2 * PAD, PER_HEIGHT + 2 * PAD];
const LOCAL = SIZE + 2;
/** Field per sample point in the block including one ring of neighbours, -1 outside. */
const FIELD_OF = new Int16Array(GW * GH);
const SAMPLES = new Int32Array(LOCAL * LOCAL);
for (let i = 0; i < FIELD_OF.length; i++) {
  const { col, row } = fieldAt({ x: ((i % GW) - PAD + 0.5) * DX, y: (Math.floor(i / GW) - PAD + 0.5) * DY });
  const inside = col >= -1 && row >= -1 && col <= SIZE && row <= SIZE;
  FIELD_OF[i] = inside ? (row + 1) * LOCAL + col + 1 : -1;
  if (inside) SAMPLES[FIELD_OF[i]!]!++;
}
/** Sample points at which a different field begins in their row. */
const FIELD_STARTS = Array.from({ length: GH }, (_, y) => {
  const starts: number[] = [];
  for (let i = y * GW; i < (y + 1) * GW; i++) if (i % GW === 0 || FIELD_OF[i] !== FIELD_OF[i - 1]) starts.push(i);
  return starts;
});
/** Working memory while measuring: area per sample point, 0 = sea. */
const AREA_AT = new Int32Array(GW * GH);
/** Sample points `from` up to before `to` in a row, all in the same field and in the same area. */
interface Run {
  from: number;
  to: number;
  area: number;
  field: number;
}

/** Connected land within one field. */
export interface Piece {
  col: number;
  row: number;
  /** Number within the field, the largest first. */
  n: number;
  mass: number;
  /** Share of the field area. */
  share: number;
  /** Neighbouring pieces with which it is really connected over land. */
  links: Piece[];
  bridge?: boolean;
}
interface Cell {
  col: number;
  row: number;
  pieces: Piece[];
  /** Total land share. */
  share: number;
  /** Land share per country. */
  countries: Map<number, number>;
  near?: Cell[];
  tip?: boolean;
  land?: boolean;
  firm?: boolean;
  done?: boolean;
}

export class CoastMap {
  readonly #lattice: Projection;
  readonly #lands: Lands;
  readonly #from: number;
  readonly #cells = new Map<number, Cell>();
  readonly #blocks = new Set<string>();
  /** Size of a field in world coordinates. */
  readonly #field: number;
  readonly #needed = new Map<Piece, Map<Piece, boolean>>();
  /** Fields that an island or a small country gets for certain. */
  readonly #given = new Map<string, readonly Cell[]>();

  constructor(lattice: Projection, lands: Lands, km: number) {
    this.#lattice = lattice;
    this.#lands = lands;
    this.#from = landFrom(km);
    this.#field = (HEX_MM * lattice.worldPerMm) ** 2 * (Math.sqrt(3) / 2);
  }

  isLand(col: number, row: number): boolean {
    return this.#isDone(this.#cell(col, row));
  }
  /** The piece of land that a land field stands for. */
  pieceOf(col: number, row: number): Piece | null {
    return this.#main(this.#cell(col, row));
  }
  /** For checking: land share and shares of the countries. */
  measure(col: number, row: number): Pick<Cell, 'share' | 'countries' | 'pieces'> & { bridge: boolean } {
    const cell = this.#cell(col, row);
    return { ...cell, bridge: !this.#isBase(cell) && this.isLand(col, row) };
  }
  /** Whether two neighbouring land fields are in reality separate coasts with sea belonging between them. */
  isStrait(a: { col: number; row: number }, b: { col: number; row: number }): boolean {
    return this.#apart(this.#cell(a.col, a.row), this.#cell(b.col, b.row));
  }

  // ---------- Measure land per field ----------

  #cell(col: number, row: number): Cell {
    const key = (row + 65536) * 2 ** 26 + col + 65536;
    let cell = this.#cells.get(key);
    if (!cell) {
      this.#measure(Math.floor(col / SIZE), Math.floor(row / SIZE));
      cell = this.#cells.get(key)!;
    }
    return cell;
  }

  #measure(bx: number, by: number): void {
    const id = `${bx},${by}`;
    if (this.#blocks.has(id)) return;
    this.#blocks.add(id);
    const { origin, worldPerMm } = this.#lattice;
    const [sx, sy] = [DX * worldPerMm, DY * worldPerMm];
    const [left, top] = [origin.x + bx * WIDTH * worldPerMm - PAD * sx, origin.y + by * HEIGHT * worldPerMm - PAD * sy];
    const [right, bottom] = [left + GW * sx, top + GH * sy];
    const { areas, joined } = this.#lands;
    const samples = { left, top, dx: sx, dy: sy, width: GW, height: GH };
    AREA_AT.fill(0);
    /** Per row, where areas begin and end; empty means only sea. */
    const edges: number[][] = Array.from({ length: GH }, () => []);
    for (let turn = Math.floor(left) - 1; turn <= Math.floor(right) + 1; turn++) {
      areas.forEach((a, i) => {
        if (a.left + turn > right || a.right + turn < left || a.top > bottom || a.bottom < top) return;
        fillArea(a.rings, { ...samples, left: left - turn }, (from, to) => {
          AREA_AT.fill(i + 1, from, to);
          edges[Math.floor(from / GW)]!.push(from, to);
        });
      });
    }

    // Pieces: connected sample points of the same field. Computation uses runs, that is, sample points side
    // by side in a row that lie in the same field and in the same area.
    const runs: Run[] = [];
    const rowStart = new Int32Array(GH + 1);
    for (let y = 0; y < GH; y++) {
      rowStart[y] = runs.length;
      if (edges[y]!.length === 0) continue;
      const end = (y + 1) * GW;
      const starts = Int32Array.from([...FIELD_STARTS[y]!, ...edges[y]!, end]).sort();
      let run = null as Run | null;
      for (let s = 0; starts[s]! < end; s++) {
        const [from, to] = [starts[s]!, starts[s + 1]!];
        if (from === to) continue;
        const [area, field] = [AREA_AT[from]!, FIELD_OF[from]!];
        if (run?.to === from && run.area === area && run.field === field) run.to = to;
        else if (area && field >= 0) runs.push((run = { from, to, area, field }));
      }
    }
    rowStart[GH] = runs.length;
    const parent = Int32Array.from(runs, (_, k) => k);
    const root = (k: number): number => {
      while (parent[k] !== k) k = parent[k] = parent[parent[k]!]!;
      return k;
    };
    const touches: number[] = [];
    let [last, answer] = [0, true];
    const near = (a: number, b: number): boolean => {
      if (a === b) return true;
      const key = a * 65536 + b;
      if (key !== last) [last, answer] = [key, joined(a - 1, b - 1)];
      return answer;
    };
    const touch = (k: number, m: number) => {
      const [p, q] = [runs[k]!, runs[m]!];
      if (!near(p.area, q.area)) return;
      if (p.field !== q.field) {
        touches.push(k, m);
        return;
      }
      const [a, b] = [root(k), root(m)];
      // The first run represents the piece; that way it has the same name in every block.
      if (a < b) parent[b] = a;
      else parent[a] = b;
    };
    for (let y = 0; y < GH; y++) {
      let m = rowStart[y + 1]!;
      const [end, below] = [rowStart[y + 1]!, y + 1 < GH ? rowStart[y + 2]! : 0];
      for (let k = rowStart[y]!; k < end; k++) {
        const run = runs[k]!;
        if (k + 1 < end && runs[k + 1]!.from === run.to) touch(k, k + 1);
        // Below, diagonally too, so that narrow necks of land connect as well.
        while (m < below && runs[m]!.to + 1 <= run.from + GW) m++;
        for (let n = m; n < below && runs[n]!.from <= run.to + GW; n++) touch(k, n);
      }
    }
    const counts = new Map<number, number>();
    const countries = new Map<number, Map<number, number>>();
    runs.forEach(({ from, to, area, field }, k) => {
      const r = root(k);
      counts.set(r, (counts.get(r) ?? 0) + to - from);
      let own = countries.get(field);
      if (!own) countries.set(field, (own = new Map()));
      const { country } = areas[area - 1]!;
      own.set(country, (own.get(country) ?? 0) + to - from);
    });
    const byField = new Map<number, { r: number; count: number }[]>();
    for (const [r, count] of counts) {
      const { field } = runs[r]!;
      const list = byField.get(field);
      if (list) list.push({ r, count });
      else byField.set(field, [{ r, count }]);
    }
    const pieceAt = new Map<number, Piece>();
    for (let f = 0; f < LOCAL * LOCAL; f++) {
      const [col, row] = [bx * SIZE + (f % LOCAL) - 1, by * SIZE + Math.floor(f / LOCAL) - 1];
      const key = (row + 65536) * 2 ** 26 + col + 65536;
      let cell = this.#cells.get(key);
      const list = (byField.get(f) ?? []).sort((a, b) => b.count - a.count || a.r - b.r);
      if (!cell) {
        cell = { col, row, share: 0, countries: new Map(), pieces: [] };
        this.#cells.set(key, cell);
        for (const [country, count] of countries.get(f) ?? []) cell.countries.set(country, count / SAMPLES[f]!);
        cell.pieces = list.map(({ r, count }, n) => ({ col, row, n, mass: areas[runs[r]!.area - 1]!.mass, share: count / SAMPLES[f]!, links: [] }));
        cell.share = cell.pieces.reduce((sum, p) => sum + p.share, 0);
      }
      list.forEach(({ r }, n) => pieceAt.set(r, cell!.pieces[n]!));
    }
    for (let k = 0; k < touches.length; k += 2) {
      const [a, b] = [pieceAt.get(root(touches[k]!)), pieceAt.get(root(touches[k + 1]!))];
      if (!a || !b || a.links.includes(b)) continue;
      a.links.push(b);
      b.links.push(a);
    }
  }

  /** Neighbouring pieces. All are only known once the own block is measured. */
  #links(p: Piece): Piece[] {
    this.#measure(Math.floor(p.col / SIZE), Math.floor(p.row / SIZE));
    return p.links;
  }
  #cellOf = (p: Piece): Cell => this.#cell(p.col, p.row);
  #near = (c: Cell): Cell[] =>
    (c.near ??= neighbors(c.col, c.row).map((n) => this.#cell(n.col, n.row)));

  // ---------- Base land, tips, bridges ----------

  #isBase = (c: Cell): boolean => c.share >= this.#from;
  /** Stands for base land: the largest piece of such a field. */
  #isGround = (p: Piece): boolean => p.n === 0 && this.#isBase(this.#cellOf(p));

  /** End of a peninsula that reaches more than one field beyond the base land. */
  #isTip(c: Cell): boolean {
    if (c.tip !== undefined) return c.tip;
    const [p] = c.pieces;
    const far = (q: Piece) => q.share >= TIP && !this.#isBase(this.#cellOf(q)) && !this.#links(q).some(this.#isGround);
    c.tip = Boolean(
      p && far(p) && this.#links(p).length > 0 &&
        this.#links(p).every((q) => q.n > 0 || !far(q) || before(q.share - p.share, p, q)),
    );
    return c.tip;
  }
  /** What is to be connected. */
  #isEnd = (p: Piece): boolean => this.#isGround(p) || (p.n === 0 && this.#isTip(this.#cellOf(p)));

  /** What it costs to make this piece land: water and foreign land in the field. */
  #cost(p: Piece): number {
    if (this.#isGround(p)) return 0;
    const cell = this.#cellOf(p);
    const rest = 0.5 * (cell.share - p.share);
    return this.#isBase(cell) ? 1 + rest : 1 - cell.share + rest;
  }
  /** Order of all connections, without ties. Negative: the first is better. */
  #compare(a: readonly [Piece, Piece], b: readonly [Piece, Piece]): number {
    const sorted = ([p, q]: readonly [Piece, Piece]) => (this.#order(p, q) > 0 ? [p, q] as const : [q, p] as const);
    const [a1, a2] = sorted(a);
    const [b1, b2] = sorted(b);
    return this.#order(a1, b1) || this.#order(a2, b2);
  }
  #order = (p: Piece, q: Piece): number => this.#cost(p) - this.#cost(q) || p.row - q.row || p.col - q.col || p.n - q.n;

  /**
   * Whether this connection is needed: within the radius no way made of only better ones leads to the same
   * target.
   */
  #isNeeded(a: Piece, b: Piece): boolean {
    const [p, q] = this.#order(a, b) < 0 ? [a, b] : [b, a];
    let known = this.#needed.get(p);
    if (!known) this.#needed.set(p, (known = new Map()));
    let answer = known.get(q);
    if (answer === undefined) known.set(q, (answer = this.#findNeeded(p, q)));
    return answer;
  }
  #findNeeded(p: Piece, q: Piece): boolean {
    const seen = new Set([p]);
    const queue = [p];
    for (const at of queue) {
      for (const next of this.#links(at)) {
        if (seen.has(next) || fieldDistance(p, next) > AROUND) continue;
        if (this.#compare([at, next], [p, q]) >= 0) continue;
        if (next === q) return false;
        seen.add(next);
        queue.push(next);
      }
    }
    return true;
  }

  /** Bridge: lies on a needed connection between two ends. */
  #isBridge(p: Piece): boolean {
    if (p.bridge !== undefined) return p.bridge;
    if (this.#isGround(p)) return (p.bridge = false);
    const arms: number[] = [];
    for (const start of this.#links(p)) {
      if (!this.#isNeeded(p, start)) continue;
      // Shortest way from here to an end without going back.
      const seen = new Set([p, start]);
      let front = [start];
      for (let steps = 1; steps < LONGEST && front.length; steps++) {
        if (front.some(this.#isEnd)) {
          arms.push(steps);
          break;
        }
        const next: Piece[] = [];
        for (const at of front) for (const other of this.#links(at)) {
          if (seen.has(other) || !this.#isNeeded(at, other)) continue;
          seen.add(other);
          next.push(other);
        }
        front = next;
      }
    }
    arms.sort((a, b) => a - b);
    // A tip needs only one arm: it is an end itself.
    return (p.bridge = arms.length > 1 && arms[0]! + arms[1]! <= LONGEST);
  }

  /** Land before the islands: base land, tips and bridges. */
  #isMainland = (c: Cell): boolean => this.#isBase(c) || this.#isTip(c) || c.pieces.some((p) => this.#isBridge(p));

  // ---------- Islands and small countries ----------

  /** The field that a small landmass or a country gets for certain; empty if it already has one. */
  #givenTo(kind: 'mass' | 'country', id: number): readonly Cell[] {
    const key = `${kind}${id}`;
    const known = this.#given.get(key);
    if (known) return known;
    const { masses, countries, areas } = this.#lands;
    const item = kind === 'mass' ? masses[id]! : countries[id]!;
    const size = item.size / this.#field;
    let result: Cell[] = [];
    if (size <= LARGE && size >= (kind === 'mass' ? FREE_ISLAND : COUNTRY)) {
      const { origin, worldPerMm } = this.#lattice;
      const cells = new Set<Cell>();
      for (const a of item.areas.map((i) => areas[i]!)) {
        if (a.size < 0.02 * item.size) continue;
        const from = fieldAt({ x: (a.left - origin.x) / worldPerMm, y: (a.top - origin.y) / worldPerMm });
        const to = fieldAt({ x: (a.right - origin.x) / worldPerMm, y: (a.bottom - origin.y) / worldPerMm });
        for (let row = from.row - 1; row <= to.row + 1; row++) for (let col = from.col - 1; col <= to.col + 1; col++) cells.add(this.#cell(col, row));
      }
      const shareIn = (c: Cell) =>
        kind === 'country' ? (c.countries.get(id) ?? 0) : c.pieces.reduce((sum, p) => sum + (p.mass === id ? p.share : 0), 0);
      const own = [...cells].filter((c) => shareIn(c) > 0);
      const has = (c: Cell) =>
        this.#isMainland(c) && (kind === 'mass' ? this.#mainMass(c) === id : 2 * shareIn(c) >= c.share || shareIn(c) >= 0.25);
      if (!own.some(has)) {
        const touching = (c: Cell) => this.#near(c).filter((n) => this.#isMainland(n) && !c.pieces.some((p) => p.mass === this.#mainMass(n))).length;
        const cost = (c: Cell) => 1 - shareIn(c) + (this.#isMainland(c) ? 1 : 0) + TOUCH * touching(c);
        const best = own.sort((a, b) => cost(a) - cost(b) || a.row - b.row || a.col - b.col)[0];
        if (best && !this.#isMainland(best) && (kind === 'country' || size >= ISLAND || touching(best) === 0)) result = [best];
      }
    }
    this.#given.set(key, result);
    return result;
  }
  #mainMass(c: Cell): number {
    const bridge = this.#isBase(c) ? undefined : c.pieces.find((p) => this.#isBridge(p));
    return (bridge ?? c.pieces[0])?.mass ?? -1;
  }
  #isGiven = (c: Cell): boolean =>
    [...new Set(c.pieces.map((p) => p.mass))].some((m) => this.#givenTo('mass', m).includes(c)) ||
    [...c.countries.keys()].some((n) => this.#givenTo('country', n).includes(c));

  /** All land before straits are opened. */
  #isLand = (c: Cell): boolean => (c.land ??= this.#isMainland(c) || this.#isGiven(c));

  #main(c: Cell): Piece | null {
    if (this.#isBase(c) || c.pieces.length < 2) return c.pieces[0] ?? null;
    const given = c.pieces.find((p) => this.#givenTo('mass', p.mass).includes(c));
    return c.pieces.find((p) => this.#isBridge(p)) ?? given ?? c.pieces[0]!;
  }

  // ---------- Straits ----------

  /** Connected nearby over land, at most `TOGETHER` steps. */
  #together(p: Piece, q: Piece): boolean {
    if (this.#links(p).includes(q)) return true;
    let front = [p];
    const seen = new Set(front);
    for (let i = 0; i < TOGETHER; i++) {
      front = front.flatMap((at) => this.#links(at).filter((n) => !seen.has(n) && seen.add(n)));
      if (seen.has(q)) return true;
    }
    return false;
  }
  #apart(a: Cell, b: Cell): boolean {
    const [p, q] = [this.#main(a), this.#main(b)];
    if (!p || !q) return false;
    if (p.mass !== q.mass) return true;
    // The same landmass, but only by a long detour, as at Gibraltar. A country is not cut up for this.
    return !this.#together(p, q) && this.#countryOf(a) !== this.#countryOf(b);
  }
  #countryOf = (c: Cell): number => [...c.countries].reduce((best, e) => (e[1] > best[1] ? e : best), [-1, 0])[0]!;

  /** Must not give way: bridge, tip, island field or field that holds its neighbours together. */
  #isFirm(c: Cell): boolean {
    if (c.firm !== undefined) return c.firm;
    const own = this.#main(c);
    if (!this.#isBase(c) || !own) return (c.firm = true);
    const near = this.#near(c).filter((n) => this.#isLand(n) && !this.#apart(c, n));
    // Only field of its landmass: only larger islands and small countries prevail against a strait.
    if (near.length === 0) {
      const { masses, countries, areas } = this.#lands;
      const country = countries[this.#countryOf(c)];
      const whole = country && country.size / this.#field <= LARGE && country.areas.every((i) => areas[i]!.size < 0.5 * country.size || areas[i]!.mass === own.mass);
      return (c.firm = Boolean(whole) || masses[own.mass]!.size / this.#field >= ISLAND);
    }
    // Without this field the neighbours must remain connected within a radius of two fields.
    const [first, ...others] = near;
    const cut = new Set(others);
    const seen = new Set([first!]);
    for (const at of seen) {
      if (cut.size === 0) break;
      for (const n of this.#near(at)) {
        if (seen.has(n) || n === c || fieldDistance(c, n) > 2 || !this.#isLand(n) || this.#apart(at, n)) continue;
        seen.add(n);
        cut.delete(n);
      }
    }
    return (c.firm = cut.size > 0);
  }

  #isDone(c: Cell): boolean {
    if (c.done !== undefined) return c.done;
    if (!this.#isLand(c)) return (c.done = false);
    const beyond = this.#near(c).filter((n) => this.#isLand(n) && this.#apart(c, n));
    if (beyond.length === 0 || this.#isFirm(c)) return (c.done = true);
    return (c.done = !beyond.some(
      (n) => this.#isFirm(n) || n.share > c.share || (n.share === c.share && (n.row - c.row || n.col - c.col) < 0),
    ));
  }
}

const before = (difference: number, a: Piece, b: Piece): boolean =>
  difference < 0 || (difference === 0 && (a.row - b.row || a.col - b.col) < 0);
