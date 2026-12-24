/**
 * Kamera des Kartenmodus: Der Rahmen steht fest, die Karte wandert darunter und rückt in Ruhe auf
 * ganze Felder ein. Ohne Browser; die Zeit in Millisekunden kommt immer von außen.
 */
import { boardSize, fieldCenter, HEX_MM, HEX_RADIUS, type Field, type Point } from '../core/hex.ts';
import {
  blocksIn,
  cornerFor,
  latticeAt,
  latticeOfPlan,
  middleOf,
  stepFor,
  type BlockRange,
  type Lattice,
} from '../geo/live/grid.ts';
import { lonLatToWorld, MAX_LATITUDE, nominalKm, worldPerMmOf, type Frame } from '../geo/mercator.ts';
import type { GeoReference } from '../core/plan.ts';
import type { Insets } from './shell.ts';
import { spreadFactor, wheelSource, type WheelInput, type WheelSource } from './wheel.ts';

/** Weiteste und nächste Zoomstufe in km je Feld bei 50° Breite. */
const FARTHEST = 213;
const NEAREST = 0.15;
/** So lange ruht die Karte, bevor sie einrückt, und so lange dauert das. */
const QUIET = 90;
const GLIDE = 220;
/** Zeitmaß, mit dem Zoom und Schwung auslaufen. */
const ZOOM_TIME = 67;
const THROW_TIME = 259;
/** Rest des Zooms (logarithmisch), der nicht mehr auffällt. */
const ZOOM_REST = 0.002;
/** Mit diesem Tempo endet der Schwung, in Bildpunkten je Millisekunde. */
const SLOWEST = 0.03;
/** Aus dieser Zeit vor dem Loslassen ergibt sich das Tempo; wer länger innehält, wirft nicht. */
const THROW_WINDOW = 80;
const THROW_PAUSE = 60;
/** Bildpunkte je Zeile, wenn der Browser das Rad in Zeilen meldet. */
const WHEEL_LINE = 40;

const ROW_MM = 1.5 * HEX_RADIUS;
/** Nördlichste Mitte, die sich in einem Plan noch als Breitengrad angeben lässt. */
const NORTH = lonLatToWorld(0, MAX_LATITUDE).y;

const clamp = (value: number, least: number, most: number): number => Math.max(least, Math.min(most, value));

/** Planfläche (`boardSize`) auf dem Bildschirm in CSS-Pixeln; der blaue Rahmen. */
export interface FrameBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Größtes Rechteck im Seitenverhältnis des Plans, mittig in der Fläche zwischen den Leisten. */
export function fitFrame(screen: { width: number; height: number }, insets: Insets, cols: number, rows: number): FrameBox {
  const size = boardSize(cols, rows);
  const [across, down] = [screen.width - insets.left - insets.right, screen.height - insets.top - insets.bottom];
  // Auch in einem winzigen Fenster bleibt ein Rahmen, sonst teilte die Kamera durch null.
  const fit = Math.max(1, Math.min(across, (down * size.width) / size.height)) / size.width;
  const [width, height] = [size.width * fit, size.height * fit];
  return { x: insets.left + (across - width) / 2, y: insets.top + (down - height) / 2, width, height };
}

/** Gitter und erstes Feld des Plans darauf. */
export interface Excerpt {
  lattice: Lattice;
  corner: Field;
}

export const excerptKey = ({ lattice, corner }: Excerpt): string => `${lattice.id}:${corner.col},${corner.row}`;

/** Wo ein vorhandener Plan liegt: auf einer Zoomstufe, wenn er genau passt, sonst auf seinem eigenen Gitter. */
export function excerptOfFrame(frame: Frame): Excerpt {
  const { cols, rows } = frame;
  const worldPerMm = worldPerMmOf(frame);
  const lattice = latticeAt(stepFor(nominalKm(worldPerMm)));
  if (Math.abs(worldPerMm / lattice.worldPerMm - 1) < 1e-9) {
    const { x, y } = lonLatToWorld(frame.lon, frame.lat);
    // Jenseits der Datumsgrenze geht das Gitter weiter und beginnt nicht von vorn.
    for (const turn of [0, 1, -1]) {
      const corner = cornerFor(lattice, { x: x + turn, y }, cols, rows);
      const middle = middleOf(lattice, corner, cols, rows);
      if (Math.hypot(middle.x - x - turn, middle.y - y) / worldPerMm < 1e-3) return { lattice, corner };
    }
  }
  return { lattice: latticeOfPlan(frame), corner: { col: 0, row: 0 } };
}

/** Maßstab und Verschiebung auf dem Bildschirm: Bildpunkt = (x, y) + Millimeter · pxPerMm. */
export interface Placement extends Point {
  pxPerMm: number;
}

/** Was unter der Rahmenmitte liegt und wie groß. Vom Bildschirm unabhängig, darum ändert ein neues Fenster nichts. */
interface Position extends Point {
  worldPerMm: number;
}

export class MapCamera {
  #cols: number;
  #rows: number;
  #height: number;
  #width: number;
  readonly #calm: boolean;
  readonly #start: Excerpt;
  /** Mitte des Anfangsausschnitts; die bleibt, auch wenn sich die Größe ändert. */
  readonly #home: Point;
  /** Zoomstufen von weit nach nah. */
  readonly #ladder: Lattice[];
  /** Nord- und Südrand der Karte. */
  readonly #world: { top: number; bottom: number };

  #box: FrameBox;
  #now: Position;
  /** Mitte, die zuletzt eingestellt wurde. Das Einrücken ändert sie nicht, sonst wanderte die Karte beim Zoomen davon. */
  #wish: Point;
  /** Der Rahmen umfasst genau ganze Felder. */
  #rested = true;
  #changed = true;
  #clock = 0;
  #lastMove = 0;
  #wheel: WheelSource = { mouse: false, time: -Infinity };

  #drag: { at: Point; moves: { at: Point; time: number }[] } | null = null;
  /** Der Weltpunkt `anchor` bleibt `offset` Millimeter neben der Rahmenmitte. `keepWish`: Zoom um die Mitte. */
  #zoom: { to: number; anchor: Point; offset: Point; keepWish: boolean } | null = null;
  /** Tempo in Welteinheiten je Millisekunde und verbleibende Zeit. */
  #throw: { x: number; y: number; left: number } | null = null;
  #glide: { from: Position; to: Position; start: number } | null = null;

  constructor({ cols, rows, box, start, calm = false }: { cols: number; rows: number; box: FrameBox; start: Excerpt; calm?: boolean }) {
    this.#cols = cols;
    this.#rows = rows;
    ({ width: this.#width, height: this.#height } = boardSize(cols, rows));
    this.#box = box;
    this.#start = start;
    this.#calm = calm;

    // Der Maßstab eines vorhandenen Plans ersetzt die nächstliegende Stufe oder verlängert die Leiter.
    const own = stepFor(nominalKm(start.lattice.worldPerMm));
    this.#ladder = [start.lattice];
    for (let step = stepFor(FARTHEST); step <= stepFor(NEAREST); step++) if (step !== own) this.#ladder.push(latticeAt(step));
    this.#ladder.sort((a, b) => b.worldPerMm - a.worldPerMm);

    this.#now = this.#positionOf(start);
    this.#wish = this.#now;
    this.#home = this.#now;
    // Ein Plan aus dem Dialog kann über 85° hinausragen und soll trotzdem dort stehen bleiben.
    const half = (this.#height / 2) * start.lattice.worldPerMm;
    this.#world = { top: Math.min(0, this.#now.y - half), bottom: Math.max(1, this.#now.y + half) };
  }

  // ---------- Auskunft ----------

  /** Weltpunkt unter der Rahmenmitte und Bildpunkte je Welteinheit. */
  get view(): { x: number; y: number; scale: number } {
    return { x: this.#now.x, y: this.#now.y, scale: this.#fit / this.#now.worldPerMm };
  }

  /** Zoomstufe, die jetzt gezeichnet und angefordert wird. */
  get lattice(): Lattice {
    return this.#ladder[this.#levelOf(this.#now.worldPerMm)]!;
  }

  /** Zug, Schwung, Animation oder noch nicht eingerückt. */
  get moving(): boolean {
    return this.#drag !== null || !this.#rested;
  }

  /** Ausschnitt unter dem Rahmen; in Bewegung der, auf den er jetzt einrücken würde. */
  get excerpt(): Excerpt {
    return this.#excerptOn(this.lattice);
  }

  /** Lage eines Gitters auf dem Bildschirm, auch eines anderen als des jetzigen. */
  placement({ origin, worldPerMm }: Lattice): Placement {
    return { ...this.toScreen(origin), pxPerMm: this.view.scale * worldPerMm };
  }

  /** Lage eines Plans auf dem Bildschirm, gemessen ab seiner linken oberen Ecke. */
  planPlacement({ lattice, corner }: Excerpt): Placement {
    const { x, y, pxPerMm } = this.placement(lattice);
    const first = fieldCenter(corner.col, corner.row);
    return { x: x + (first.x - HEX_MM / 2) * pxPerMm, y: y + (first.y - HEX_RADIUS) * pxPerMm, pxPerMm };
  }

  toWorld(screen: Point): Point {
    const { x, y, scale } = this.view;
    const middle = this.#middle;
    return { x: x + (screen.x - middle.x) / scale, y: y + (screen.y - middle.y) / scale };
  }

  toScreen(world: Point): Point {
    const { x, y, scale } = this.view;
    const middle = this.#middle;
    return { x: middle.x + (world.x - x) * scale, y: middle.y + (world.y - y) * scale };
  }

  /** Blöcke von `lattice`, die der ganze Bildschirm zeigt. */
  visibleBlocks(screen: { width: number; height: number }): BlockRange {
    const a = this.toWorld({ x: 0, y: 0 });
    const b = this.toWorld({ x: screen.width, y: screen.height });
    return blocksIn(this.lattice, { left: a.x, top: a.y, right: b.x, bottom: b.y });
  }

  // ---------- Eingaben ----------

  /** Neue Fenstergröße; Mitte und Stufe bleiben. */
  resize(box: FrameBox): void {
    this.#box = box;
    this.#changed = true;
  }

  /** Neue Plangröße bei gleicher eingestellter Mitte und Zoomstufe, mit dem Rahmen dazu. */
  resizePlan(cols: number, rows: number, box: FrameBox, now: number): void {
    this.#advance(now);
    const lattice = this.#ladder[this.#levelOf(this.#goal)]!;
    this.#cols = cols;
    this.#rows = rows;
    ({ width: this.#width, height: this.#height } = boardSize(cols, rows));
    this.#box = box;
    this.#drag = null;
    this.#rest(this.#positionOf(this.#excerptOn(lattice)));
  }

  dragStart(at: Point, now: number): void {
    this.#advance(now);
    // Anfassen hält alles an, auch auf halbem Weg zu einem anderen Feld.
    if (!this.#rested) this.#wish = this.#now;
    this.#stop();
    this.#drag = { at, moves: [{ at, time: this.#clock }] };
  }

  dragMove(at: Point, now: number): void {
    this.#advance(now);
    if (!this.#drag) return;
    this.#shift(at.x - this.#drag.at.x, at.y - this.#drag.at.y);
    this.#drag.at = at;
    this.#drag.moves = this.#drag.moves.filter((m) => m.time >= this.#clock - THROW_WINDOW);
    this.#drag.moves.push({ at, time: this.#clock });
  }

  dragEnd(now: number): void {
    this.#advance(now);
    if (!this.#drag) return;
    const [first, last] = [this.#drag.moves[0]!, this.#drag.moves.at(-1)!];
    this.#drag = null;
    this.#lastMove = this.#clock;
    if (this.#rested) return;
    if (this.#calm) return this.#settle();
    const time = last.time - first.time;
    if (this.#zoom || this.#clock - last.time >= THROW_PAUSE || time <= 5) return;
    const [x, y] = [(last.at.x - first.at.x) / time, (last.at.y - first.at.y) / time];
    const left = THROW_TIME * Math.log(Math.hypot(x, y) / SLOWEST);
    const { scale } = this.view;
    if (left > 0) this.#throw = { x: x / scale, y: y / scale, left };
  }

  /** Mausrad zoomt um den Zeiger, Wischen auf dem Trackpad verschiebt, Spreizen (Strg + Rad) zoomt stufenlos. */
  wheel(input: WheelInput & { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }, at: Point, now: number): void {
    this.#advance(now);
    this.#wheel = wheelSource(input, now, this.#wheel);
    const { deltaX, deltaY, shiftKey } = input;
    const unit = input.deltaMode === 0 ? 1 : WHEEL_LINE;
    if (input.ctrlKey || input.metaKey) {
      this.#spread(spreadFactor(deltaY), at);
    } else if (this.#wheel.mouse && !shiftKey) {
      // Schnelles Drehen fasst der Browser zu mehreren Rasten zusammen.
      const notches = Math.max(1, Math.round(Math.abs(input.wheelDeltaY ?? 0) / 120));
      if (deltaY !== 0) this.zoom(-Math.sign(deltaY) * notches, at, now);
    } else if (shiftKey && deltaX === 0) {
      this.#shift(-deltaY * unit, 0);
    } else {
      this.#shift(-deltaX * unit, -deltaY * unit);
    }
  }

  /** Um ganze Stufen näher (> 0) oder weiter weg; `at: null` zoomt um die Rahmenmitte. */
  zoom(steps: number, at: Point | null, now: number): void {
    this.#advance(now);
    const from = this.#now;
    const level = clamp(this.#levelOf(this.#goal) + steps, 0, this.#ladder.length - 1);
    const to = this.#ladder[level]!.worldPerMm;
    if (to === from.worldPerMm) {
      this.#zoom = null;
      return;
    }
    this.#stop();
    if (at) {
      this.#zoom = { to, anchor: this.toWorld(at), offset: this.#offsetOf(at), keepWish: false };
    } else {
      // Das Einrücken geht dabei wieder auf: Am Ende steht die eingestellte Mitte unter der Rahmenmitte.
      const change = to - from.worldPerMm;
      const offset = { x: (from.x - this.#wish.x) / change, y: (from.y - this.#wish.y) / change };
      const anchor = { x: from.x + offset.x * from.worldPerMm, y: from.y + offset.y * from.worldPerMm };
      this.#zoom = { to, anchor, offset, keepWish: true };
    }
    this.#rested = false;
    if (this.#calm) {
      this.#zoomTo(to);
      this.#zoom = null;
      if (!this.#drag) this.#settle();
    }
  }

  /** Tastatur: um ganze Felder. Eine einzelne Reihe rückt ein halbes Feld zur Seite, die nächste wieder zurück. */
  pan(cols: number, rows: number, now: number): void {
    this.#advance(now);
    if (this.#drag) return;
    const lattice = this.#ladder[this.#levelOf(this.#goal)]!;
    const { corner } = this.#excerptOn(lattice);
    const next = { col: corner.col + cols, row: this.#rowWithin(lattice, corner.row + rows) };
    this.#wish = this.#positionOf({ lattice, corner: next });
    this.#stop();
    this.#settle(lattice);
  }

  /** Sprung an einen Ort, auf die Stufe, die dem Maßstab am nächsten liegt. */
  show(target: GeoReference, now: number): void {
    const lattice = this.#ladder[this.#levelOf(worldPerMmOf(target))]!;
    this.#jump(lattice, lonLatToWorld(target.lon, target.lat), now);
  }

  /** Zurück zum Anfangsausschnitt. */
  reset(now: number): void {
    this.#jump(this.#start.lattice, this.#home, now);
  }

  /** Führt Animationen weiter; wahr, wenn neu gezeichnet werden muss. */
  update(now: number): boolean {
    this.#advance(now);
    const changed = this.#changed;
    this.#changed = false;
    return changed;
  }

  // ---------- Bewegung ----------

  /** Bringt die Karte auf den Stand von `now`. Jede Eingabe ruft das zuerst auf, so zählt nie die Zeit davor mit. */
  #advance(now: number): void {
    const passed = Math.max(0, now - this.#clock);
    this.#clock += passed;
    if (this.#zoom) {
      const { to } = this.#zoom;
      const rest = Math.log(to / this.#now.worldPerMm) * Math.exp(-passed / ZOOM_TIME);
      const done = Math.abs(rest) < ZOOM_REST;
      this.#zoomTo(done ? to : to * Math.exp(-rest));
      if (done) this.#zoom = null;
    } else if (this.#throw) {
      const { x, y, left } = this.#throw;
      const time = Math.min(passed, left);
      const slower = Math.exp(-time / THROW_TIME);
      const way = THROW_TIME * (1 - slower);
      this.#place(this.#now.x - x * way, this.#now.y - y * way, this.#now.worldPerMm);
      this.#wish = this.#now;
      this.#throw = time < left ? { x: x * slower, y: y * slower, left: left - time } : null;
    } else if (this.#glide) {
      const { from, to, start } = this.#glide;
      const t = Math.min(1, (this.#clock - start) / GLIDE);
      const eased = 1 - (1 - t) ** 3;
      if (t === 1) this.#rest(to);
      else {
        this.#now = {
          x: from.x + (to.x - from.x) * eased,
          y: from.y + (to.y - from.y) * eased,
          worldPerMm: from.worldPerMm * (to.worldPerMm / from.worldPerMm) ** eased,
        };
        this.#changed = true;
      }
    } else if (!this.#drag && !this.#rested && this.#clock - this.#lastMove >= QUIET) {
      this.#settle();
    }
  }

  /** Rückt auf ganze Felder ein. */
  #settle(lattice = this.lattice): void {
    const to = this.#positionOf(this.#excerptOn(lattice));
    if (this.#calm) return this.#rest(to);
    this.#rested = false;
    this.#glide = { from: this.#now, to, start: this.#clock };
  }

  #rest(position: Position): void {
    this.#stop();
    this.#now = position;
    this.#rested = true;
    this.#changed = true;
  }

  #jump(lattice: Lattice, wish: Point, now: number): void {
    this.#advance(now);
    this.#wish = wish;
    this.#rest(this.#positionOf(this.#excerptOn(lattice)));
  }

  #stop(): void {
    this.#zoom = this.#throw = this.#glide = null;
  }

  /** Verschiebt die Karte um Bildpunkte. Ein laufender Zoom geht dabei weiter. */
  #shift(dx: number, dy: number): void {
    if (dx === 0 && dy === 0) return;
    this.#throw = this.#glide = null;
    const [x, y] = [dx / this.#fit, dy / this.#fit];
    if (this.#zoom) {
      const { offset } = this.#zoom;
      this.#zoom = { ...this.#zoom, offset: { x: offset.x + x, y: offset.y + y }, keepWish: false };
    }
    const { worldPerMm } = this.#now;
    this.#place(this.#now.x - x * worldPerMm, this.#now.y - y * worldPerMm, worldPerMm);
    this.#wish = this.#now;
  }

  #spread(factor: number, at: Point): void {
    const to = clamp(this.#now.worldPerMm / factor, this.#ladder.at(-1)!.worldPerMm, this.#ladder[0]!.worldPerMm);
    if (to === this.#now.worldPerMm) return;
    this.#stop();
    this.#zoom = { to, anchor: this.toWorld(at), offset: this.#offsetOf(at), keepWish: false };
    this.#zoomTo(to);
    this.#zoom = null;
  }

  /** Setzt den Maßstab des laufenden Zooms. */
  #zoomTo(worldPerMm: number): void {
    const { anchor, offset, keepWish } = this.#zoom!;
    this.#place(anchor.x - offset.x * worldPerMm, anchor.y - offset.y * worldPerMm, worldPerMm);
    if (!keepWish) this.#wish = this.#now;
  }

  #place(x: number, y: number, worldPerMm: number): void {
    const { least, most } = this.#limits(worldPerMm);
    this.#now = { x, y: clamp(y, least, most), worldPerMm };
    this.#rested = false;
    this.#changed = true;
    this.#lastMove = this.#clock;
  }

  // ---------- Rechnen ----------

  /** Bildpunkte je Millimeter in der Ruhelage. */
  get #fit(): number {
    return this.#box.width / this.#width;
  }

  get #middle(): Point {
    const { x, y, width, height } = this.#box;
    return { x: x + width / 2, y: y + height / 2 };
  }

  #offsetOf(at: Point): Point {
    const middle = this.#middle;
    return { x: (at.x - middle.x) / this.#fit, y: (at.y - middle.y) / this.#fit };
  }

  /** Maßstab, auf den eine laufende Animation zusteuert. */
  get #goal(): number {
    return this.#zoom?.to ?? this.#glide?.to.worldPerMm ?? this.#now.worldPerMm;
  }

  /** Nächstliegende Stufe der Leiter. */
  #levelOf(worldPerMm: number): number {
    const off = this.#ladder.map((l) => Math.abs(Math.log(l.worldPerMm / worldPerMm)));
    return off.indexOf(Math.min(...off));
  }

  #positionOf({ lattice, corner }: Excerpt): Position {
    return { ...middleOf(lattice, corner, this.#cols, this.#rows), worldPerMm: lattice.worldPerMm };
  }

  /** Ausschnitt dieser Stufe, der der eingestellten Mitte am nächsten liegt und nicht über den Kartenrand ragt. */
  #excerptOn(lattice: Lattice): Excerpt {
    const corner = cornerFor(lattice, this.#wish, this.#cols, this.#rows);
    const row = this.#rowWithin(lattice, corner.row);
    if (row === corner.row) return { lattice, corner };
    const { y } = this.#positionOf({ lattice, corner: { col: 0, row } });
    return { lattice, corner: cornerFor(lattice, { x: this.#wish.x, y }, this.#cols, this.#rows) };
  }

  #rowWithin(lattice: Lattice, row: number): number {
    const { least, most } = this.#limits(lattice.worldPerMm);
    const top = this.#positionOf({ lattice, corner: { col: 0, row: 0 } }).y;
    const rowAt = (y: number) => (y - top) / (ROW_MM * lattice.worldPerMm);
    // Spielraum für Rundung; `+ 0` macht aus -0 eine 0.
    return clamp(row, Math.ceil(rowAt(least) - 1e-6), Math.floor(rowAt(most) + 1e-6)) + 0;
  }

  /** Grenzen für die Mitte, damit der Rahmen auf der Karte bleibt. */
  #limits(worldPerMm: number): { least: number; most: number } {
    const { top, bottom } = this.#world;
    const half = Math.min((this.#height / 2) * worldPerMm, (bottom - top) / 2);
    return { least: Math.max(top + half, NORTH), most: Math.min(bottom - half, 1 - NORTH) };
  }
}
