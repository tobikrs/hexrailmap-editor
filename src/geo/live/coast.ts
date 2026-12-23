/**
 * Küste weit herausgezoomt: Land geht vor Meer. Was über Land zusammenhängt, bleibt zusammen,
 * getrennte Landmassen bleiben getrennt. Jedes Feld hängt nur von Zoomstufe und Ort ab, nie vom
 * Ausschnitt: Alle Schritte fragen feste Nachbarschaften im Weltraster ab.
 *
 * 1. Grundregel: Ein Feld ist Land, wenn genug davon über Wasser liegt (`landFrom`).
 * 2. Spitzen: Reicht eine Halbinsel weiter als ein Feld über das Grundland hinaus, zählt ihr Ende mit.
 * 3. Brücken: Grundland und Spitzen, die über Land zusammenhängen, werden auf dem Weg mit dem
 *    wenigsten Wasser verbunden. Gewählt wird wie bei einem Netz mit kürzesten Leitungen: Eine
 *    Verbindung entfällt nur, wenn im Umkreis eine bessere dieselben Teile verbindet.
 * 4. Inseln und Länder ohne Feld bekommen ihr bestes, möglichst ohne fremdes Land zu berühren.
 * 5. Meerengen: Stoßen getrennte Landmassen aneinander, wird das schwächere Feld wieder Meer,
 *    außer es ist Brücke, Spitze, Insel oder hält sein Land zusammen.
 */
import { fieldAt, fieldDistance, HEX_MM, HEX_RADIUS, neighbors } from '../../core/hex.ts';
import type { Projection } from '../mercator.ts';
import type { Lands } from './lands.ts';

/** Ab dieser Feldbreite (km bei 50° Breite) gilt diese Küste; darunter sind die Kartenkacheln genauer. */
export const COAST_FROM = 9;
/** Bis `NEAR_KM` genügt wie bisher die Hälfte Land, ab `FAR_KM` der Anteil `FAR_LAND`. */
const NEAR_KM = 20;
const FAR_KM = 60;
const FAR_LAND = 0.42;
/** Umkreis in Feldern, in dem eine bessere Verbindung gesucht wird. */
const AROUND = 6;
/** Längste Brücke von Land zu Land, in Schritten. */
const LONGEST = 8;
/** Kleinster Landanteil einer Spitze. */
const TIP = 0.2;
/** Ab dieser Fläche in Feldern bekommt eine Insel ein Feld; kleinere ab `FREE_ISLAND` nur frei im Meer, sonst wüchse etwa Fünen Jütland und Seeland zusammen. */
const ISLAND = 0.6;
const FREE_ISLAND = 0.2;
/** Größere Landmassen haben immer Grundland. */
const LARGE = 12;
/** Ab dieser Fläche in Feldern fehlt kein Land. */
export const COUNTRY = 0.25;
/** So viele Schritte über Land zählen noch als „hängt hier zusammen“. */
const TOGETHER = 4;
/** Nachteil je fremdem Nachbarfeld bei der Wahl des Inselfelds. */
const TOUCH = 0.35;

/** Kleinster Landanteil für Grundland. */
export function landFrom(km: number): number {
  const t = Math.log(km / NEAR_KM) / Math.log(FAR_KM / NEAR_KM);
  return 0.5 + (FAR_LAND - 0.5) * Math.max(0, Math.min(1, t));
}

/** Felder je Rechenblock; gerade, damit jeder Block gleich versetzte Reihen hat. */
const SIZE = 16;
const [WIDTH, HEIGHT] = [SIZE * HEX_MM, SIZE * 1.5 * HEX_RADIUS];
/** Messpunkte: rund 0,3 mm auseinander, 1.386 je Feld. */
const [PER_WIDTH, PER_HEIGHT] = [640, 554];
const [DX, DY] = [WIDTH / PER_WIDTH, HEIGHT / PER_HEIGHT];
/** Rand in Messpunkten, damit die Nachbarfelder ganz dabei sind. */
const PAD = 64;
const [GW, GH] = [PER_WIDTH + 2 * PAD, PER_HEIGHT + 2 * PAD];
const LOCAL = SIZE + 2;
/** Feld je Messpunkt im Block samt einem Ring von Nachbarn, -1 außerhalb. */
const FIELD_OF = new Int16Array(GW * GH);
const SAMPLES = new Int32Array(LOCAL * LOCAL);
for (let i = 0; i < FIELD_OF.length; i++) {
  const { col, row } = fieldAt({ x: ((i % GW) - PAD + 0.5) * DX, y: (Math.floor(i / GW) - PAD + 0.5) * DY });
  const inside = col >= -1 && row >= -1 && col <= SIZE && row <= SIZE;
  FIELD_OF[i] = inside ? (row + 1) * LOCAL + col + 1 : -1;
  if (inside) SAMPLES[FIELD_OF[i]!]!++;
}
/** Messpunkte, an denen in ihrer Zeile ein anderes Feld beginnt. */
const FIELD_STARTS = Array.from({ length: GH }, (_, y) => {
  const starts: number[] = [];
  for (let i = y * GW; i < (y + 1) * GW; i++) if (i % GW === 0 || FIELD_OF[i] !== FIELD_OF[i - 1]) starts.push(i);
  return starts;
});
/** Arbeitsspeicher beim Messen: Fläche je Messpunkt, 0 = Meer. */
const AREA_AT = new Int32Array(GW * GH);
/** Messpunkte `from` bis vor `to` in einer Zeile, alle im selben Feld und in derselben Fläche. */
interface Run {
  from: number;
  to: number;
  area: number;
  field: number;
}

/** Zusammenhängendes Land innerhalb eines Felds. */
export interface Piece {
  col: number;
  row: number;
  /** Nummer im Feld, das größte zuerst. */
  n: number;
  mass: number;
  /** Anteil an der Feldfläche. */
  share: number;
  /** Nachbarstücke, mit denen es wirklich über Land verbunden ist. */
  links: Piece[];
  bridge?: boolean;
}
interface Cell {
  col: number;
  row: number;
  pieces: Piece[];
  /** Landanteil insgesamt. */
  share: number;
  /** Landanteil je Land. */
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
  /** Größe eines Felds in Weltkoordinaten. */
  readonly #field: number;
  readonly #needed = new Map<Piece, Map<Piece, boolean>>();
  /** Felder, die eine Insel oder ein kleines Land sicher bekommt. */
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
  /** Das Stück Land, für das ein Landfeld steht. */
  pieceOf(col: number, row: number): Piece | null {
    return this.#main(this.#cell(col, row));
  }
  /** Zum Prüfen: Landanteil und Anteile der Länder. */
  measure(col: number, row: number): Pick<Cell, 'share' | 'countries' | 'pieces'> & { bridge: boolean } {
    const cell = this.#cell(col, row);
    return { ...cell, bridge: !this.#isBase(cell) && this.isLand(col, row) };
  }
  /** Ob zwei benachbarte Landfelder in Wirklichkeit getrennte Küsten sind, zwischen die Meer gehört. */
  isStrait(a: { col: number; row: number }, b: { col: number; row: number }): boolean {
    return this.#apart(this.#cell(a.col, a.row), this.#cell(b.col, b.row));
  }

  // ---------- Land je Feld messen ----------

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
    AREA_AT.fill(0);
    /** Je Zeile, wo Flächen beginnen und enden; leer heißt nur Meer. */
    const edges: number[][] = Array.from({ length: GH }, () => []);
    for (let turn = Math.floor(left) - 1; turn <= Math.floor(right) + 1; turn++) {
      areas.forEach((a, i) => {
        if (a.left + turn > right || a.right + turn < left || a.top > bottom || a.bottom < top) return;
        fill(a.rings, left - turn, top, sx, sy, (from, to) => {
          AREA_AT.fill(i + 1, from, to);
          edges[Math.floor(from / GW)]!.push(from, to);
        });
      });
    }

    // Stücke: verbundene Messpunkte desselben Felds. Gerechnet wird mit Läufen, also Messpunkten
    // nebeneinander in einer Zeile, die im selben Feld und in derselben Fläche liegen.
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
      // Der erste Lauf vertritt das Stück; so heißt es in jedem Block gleich.
      if (a < b) parent[b] = a;
      else parent[a] = b;
    };
    for (let y = 0; y < GH; y++) {
      let m = rowStart[y + 1]!;
      const [end, below] = [rowStart[y + 1]!, y + 1 < GH ? rowStart[y + 2]! : 0];
      for (let k = rowStart[y]!; k < end; k++) {
        const run = runs[k]!;
        if (k + 1 < end && runs[k + 1]!.from === run.to) touch(k, k + 1);
        // Darunter auch schräg, damit auch schmale Landengen verbinden.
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

  /** Nachbarstücke. Erst wenn der eigene Block gemessen ist, sind alle bekannt. */
  #links(p: Piece): Piece[] {
    this.#measure(Math.floor(p.col / SIZE), Math.floor(p.row / SIZE));
    return p.links;
  }
  #cellOf = (p: Piece): Cell => this.#cell(p.col, p.row);
  #near = (c: Cell): Cell[] =>
    (c.near ??= neighbors(c.col, c.row).map((n) => this.#cell(n.col, n.row)));

  // ---------- Grundland, Spitzen, Brücken ----------

  #isBase = (c: Cell): boolean => c.share >= this.#from;
  /** Steht für Grundland: das größte Stück eines solchen Felds. */
  #isGround = (p: Piece): boolean => p.n === 0 && this.#isBase(this.#cellOf(p));

  /** Ende einer Halbinsel, die mehr als ein Feld über das Grundland hinausreicht. */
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
  /** Was verbunden werden soll. */
  #isEnd = (p: Piece): boolean => this.#isGround(p) || (p.n === 0 && this.#isTip(this.#cellOf(p)));

  /** Was es kostet, dieses Stück zu Land zu machen: Wasser und fremdes Land im Feld. */
  #cost(p: Piece): number {
    if (this.#isGround(p)) return 0;
    const cell = this.#cellOf(p);
    const rest = 0.5 * (cell.share - p.share);
    return this.#isBase(cell) ? 1 + rest : 1 - cell.share + rest;
  }
  /** Reihenfolge aller Verbindungen, ohne Gleichstand. Negativ: die erste ist besser. */
  #compare(a: readonly [Piece, Piece], b: readonly [Piece, Piece]): number {
    const sorted = ([p, q]: readonly [Piece, Piece]) => (this.#order(p, q) > 0 ? [p, q] as const : [q, p] as const);
    const [a1, a2] = sorted(a);
    const [b1, b2] = sorted(b);
    return this.#order(a1, b1) || this.#order(a2, b2);
  }
  #order = (p: Piece, q: Piece): number => this.#cost(p) - this.#cost(q) || p.row - q.row || p.col - q.col || p.n - q.n;

  /** Ob diese Verbindung gebraucht wird: Im Umkreis führt kein Weg aus lauter besseren zum selben Ziel. */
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

  /** Brücke: liegt auf einer gebrauchten Verbindung zwischen zwei Enden. */
  #isBridge(p: Piece): boolean {
    if (p.bridge !== undefined) return p.bridge;
    if (this.#isGround(p)) return (p.bridge = false);
    const arms: number[] = [];
    for (const start of this.#links(p)) {
      if (!this.#isNeeded(p, start)) continue;
      // Kürzester Weg von hier zu einem Ende, ohne zurückzugehen.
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
    // Eine Spitze braucht nur einen Arm: Sie ist selbst ein Ende.
    return (p.bridge = arms.length > 1 && arms[0]! + arms[1]! <= LONGEST);
  }

  /** Land vor den Inseln: Grundland, Spitzen und Brücken. */
  #isMainland = (c: Cell): boolean => this.#isBase(c) || this.#isTip(c) || c.pieces.some((p) => this.#isBridge(p));

  // ---------- Inseln und kleine Länder ----------

  /** Das Feld, das eine kleine Landmasse oder ein Land sicher bekommt; leer, wenn es schon eines hat. */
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

  /** Alles Land, bevor Meerengen geöffnet werden. */
  #isLand = (c: Cell): boolean => (c.land ??= this.#isMainland(c) || this.#isGiven(c));

  #main(c: Cell): Piece | null {
    if (this.#isBase(c) || c.pieces.length < 2) return c.pieces[0] ?? null;
    const given = c.pieces.find((p) => this.#givenTo('mass', p.mass).includes(c));
    return c.pieces.find((p) => this.#isBridge(p)) ?? given ?? c.pieces[0]!;
  }

  // ---------- Meerengen ----------

  /** Nah über Land verbunden, höchstens `TOGETHER` Schritte. */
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
    // Dieselbe Landmasse, aber nur auf weitem Umweg, etwa an Gibraltar. Ein Land wird dafür nicht zerschnitten.
    return !this.#together(p, q) && this.#countryOf(a) !== this.#countryOf(b);
  }
  #countryOf = (c: Cell): number => [...c.countries].reduce((best, e) => (e[1] > best[1] ? e : best), [-1, 0])[0]!;

  /** Darf nicht weichen: Brücke, Spitze, Inselfeld oder Feld, das seine Nachbarn zusammenhält. */
  #isFirm(c: Cell): boolean {
    if (c.firm !== undefined) return c.firm;
    const own = this.#main(c);
    if (!this.#isBase(c) || !own) return (c.firm = true);
    const near = this.#near(c).filter((n) => this.#isLand(n) && !this.#apart(c, n));
    // Einziges Feld seiner Landmasse: Nur größere Inseln und kleine Länder setzen sich gegen eine Meerenge durch.
    if (near.length === 0) {
      const { masses, countries, areas } = this.#lands;
      const country = countries[this.#countryOf(c)];
      const whole = country && country.size / this.#field <= LARGE && country.areas.every((i) => areas[i]!.size < 0.5 * country.size || areas[i]!.mass === own.mass);
      return (c.firm = Boolean(whole) || masses[own.mass]!.size / this.#field >= ISLAND);
    }
    // Ohne dieses Feld müssen die Nachbarn über zwei Felder Umkreis verbunden bleiben.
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

/** Ruft `paint` für jede Strecke von Messpunkten in der Fläche auf, das Ende zählt nicht mit (Gerade-ungerade-Regel). */
function fill(rings: readonly Float64Array[], left: number, top: number, sx: number, sy: number, paint: (from: number, to: number) => void): void {
  const rows = new Map<number, number[]>();
  for (const ring of rings) {
    const n = ring.length;
    let [px, py] = [ring[n - 2]!, (ring[n - 1]! - top) / sy - 0.5];
    for (let i = 0; i < n; i += 2) {
      const [x, y] = [ring[i]!, (ring[i + 1]! - top) / sy - 0.5];
      if (y !== py) {
        const [x1, y1, x2, y2] = y > py ? [px, py, x, y] : [x, y, px, py];
        const to = Math.min(GH - 1, Math.ceil(y2) - 1);
        for (let r = Math.max(0, Math.ceil(y1)); r <= to; r++) {
          const cross = (x1 + ((r - y1) / (y2 - y1)) * (x2 - x1) - left) / sx - 0.5;
          const list = rows.get(r);
          if (list) list.push(cross);
          else rows.set(r, [cross]);
        }
      }
      [px, py] = [x, y];
    }
  }
  for (const [r, list] of rows) {
    list.sort((a, b) => a - b);
    for (let i = 0; i + 1 < list.length; i += 2) {
      const from = Math.max(0, Math.ceil(list[i]!));
      const to = Math.min(GW, Math.ceil(list[i + 1]!));
      if (from < to) paint(r * GW + from, r * GW + to);
    }
  }
}
