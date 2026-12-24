/**
 * Camera of map mode: the frame stands still, the map moves beneath it and at rest snaps to whole fields.
 * Without a browser; the time in milliseconds always comes from outside.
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

/** Furthest and closest zoom level in km per field at 50° latitude. */
const FARTHEST = 213;
const NEAREST = 0.15;
/** This long the map rests before it snaps in, and this long that takes. */
const QUIET = 90;
const GLIDE = 220;
/** Time measure with which zoom and momentum die out. */
const ZOOM_TIME = 67;
const THROW_TIME = 259;
/** Remainder of the zoom (logarithmic) that is no longer noticeable. */
const ZOOM_REST = 0.002;
/** At this speed the momentum ends, in pixels per millisecond. */
const SLOWEST = 0.03;
/** The speed results from this time before release; whoever pauses longer does not throw. */
const THROW_WINDOW = 80;
const THROW_PAUSE = 60;
/** Pixels per line when the browser reports the wheel in lines. */
const WHEEL_LINE = 40;

const ROW_MM = 1.5 * HEX_RADIUS;
/** Northernmost centre that can still be given as a latitude in a plan. */
const NORTH = lonLatToWorld(0, MAX_LATITUDE).y;

const clamp = (value: number, least: number, most: number): number => Math.max(least, Math.min(most, value));

/** Plan area (`boardSize`) on the screen in CSS pixels; the blue frame. */
export interface FrameBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Largest rectangle in the aspect ratio of the plan, centred in the area between the bars. */
export function fitFrame(screen: { width: number; height: number }, insets: Insets, cols: number, rows: number): FrameBox {
  const size = boardSize(cols, rows);
  const [across, down] = [screen.width - insets.left - insets.right, screen.height - insets.top - insets.bottom];
  // Even in a tiny window a frame remains, otherwise the camera would divide by zero.
  const fit = Math.max(1, Math.min(across, (down * size.width) / size.height)) / size.width;
  const [width, height] = [size.width * fit, size.height * fit];
  return { x: insets.left + (across - width) / 2, y: insets.top + (down - height) / 2, width, height };
}

/** Grid and first field of the plan on it. */
export interface Excerpt {
  lattice: Lattice;
  corner: Field;
}

export const excerptKey = ({ lattice, corner }: Excerpt): string => `${lattice.id}:${corner.col},${corner.row}`;

/** Where an existing plan lies: on a zoom level if it fits exactly, otherwise on its own grid. */
export function excerptOfFrame(frame: Frame): Excerpt {
  const { cols, rows } = frame;
  const worldPerMm = worldPerMmOf(frame);
  const lattice = latticeAt(stepFor(nominalKm(worldPerMm)));
  if (Math.abs(worldPerMm / lattice.worldPerMm - 1) < 1e-9) {
    const { x, y } = lonLatToWorld(frame.lon, frame.lat);
    // Beyond the date line the grid continues and does not start over.
    for (const turn of [0, 1, -1]) {
      const corner = cornerFor(lattice, { x: x + turn, y }, cols, rows);
      const middle = middleOf(lattice, corner, cols, rows);
      if (Math.hypot(middle.x - x - turn, middle.y - y) / worldPerMm < 1e-3) return { lattice, corner };
    }
  }
  return { lattice: latticeOfPlan(frame), corner: { col: 0, row: 0 } };
}

/** Scale and offset on the screen: pixel = (x, y) + millimetres · pxPerMm. */
export interface Placement extends Point {
  pxPerMm: number;
}

/**
 * What lies under the frame centre and how large. Independent of the screen, so a new window changes nothing.
 */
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
  /** Centre of the initial excerpt; it stays even if the size changes. */
  readonly #home: Point;
  /** Zoom levels from far to near. */
  readonly #ladder: Lattice[];
  /** North and south edge of the map. */
  readonly #world: { top: number; bottom: number };

  #box: FrameBox;
  #now: Position;
  /**
   * Centre that was set last. Snapping does not change it, otherwise the map would drift away when zooming.
   */
  #wish: Point;
  /** The frame encloses exactly whole fields. */
  #rested = true;
  #changed = true;
  #clock = 0;
  #lastMove = 0;
  #wheel: WheelSource = { mouse: false, time: -Infinity };

  #drag: { at: Point; moves: { at: Point; time: number }[] } | null = null;
  /**
   * The world point `anchor` stays `offset` millimetres from the frame centre. `keepWish`: zoom about the
   * centre.
   */
  #zoom: { to: number; anchor: Point; offset: Point; keepWish: boolean } | null = null;
  /** Speed in world units per millisecond and remaining time. */
  #throw: { x: number; y: number; left: number } | null = null;
  #glide: { from: Position; to: Position; start: number } | null = null;

  constructor({ cols, rows, box, start, calm = false }: { cols: number; rows: number; box: FrameBox; start: Excerpt; calm?: boolean }) {
    this.#cols = cols;
    this.#rows = rows;
    ({ width: this.#width, height: this.#height } = boardSize(cols, rows));
    this.#box = box;
    this.#start = start;
    this.#calm = calm;

    // The scale of an existing plan replaces the nearest level or extends the ladder.
    const own = stepFor(nominalKm(start.lattice.worldPerMm));
    this.#ladder = [start.lattice];
    for (let step = stepFor(FARTHEST); step <= stepFor(NEAREST); step++) if (step !== own) this.#ladder.push(latticeAt(step));
    this.#ladder.sort((a, b) => b.worldPerMm - a.worldPerMm);

    this.#now = this.#positionOf(start);
    this.#wish = this.#now;
    this.#home = this.#now;
    // A plan from the dialog can protrude beyond 85° and should still stay there.
    const half = (this.#height / 2) * start.lattice.worldPerMm;
    this.#world = { top: Math.min(0, this.#now.y - half), bottom: Math.max(1, this.#now.y + half) };
  }

  // ---------- Queries ----------

  /** World point under the frame centre and pixels per world unit. */
  get view(): { x: number; y: number; scale: number } {
    return { x: this.#now.x, y: this.#now.y, scale: this.#fit / this.#now.worldPerMm };
  }

  /** Zoom level that is now drawn and requested. */
  get lattice(): Lattice {
    return this.#ladder[this.#levelOf(this.#now.worldPerMm)]!;
  }

  /** Drag, momentum, animation or not yet snapped in. */
  get moving(): boolean {
    return this.#drag !== null || !this.#rested;
  }

  /** Excerpt under the frame; while moving, the one it would now snap to. */
  get excerpt(): Excerpt {
    return this.#excerptOn(this.lattice);
  }

  /** Position of a grid on the screen, also of another than the current one. */
  placement({ origin, worldPerMm }: Lattice): Placement {
    return { ...this.toScreen(origin), pxPerMm: this.view.scale * worldPerMm };
  }

  /** Position of a plan on the screen, measured from its top left corner. */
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

  /** Blocks of `lattice` that the whole screen shows. */
  visibleBlocks(screen: { width: number; height: number }): BlockRange {
    const a = this.toWorld({ x: 0, y: 0 });
    const b = this.toWorld({ x: screen.width, y: screen.height });
    return blocksIn(this.lattice, { left: a.x, top: a.y, right: b.x, bottom: b.y });
  }

  // ---------- Input ----------

  /** New window size; centre and level stay. */
  resize(box: FrameBox): void {
    this.#box = box;
    this.#changed = true;
  }

  /** New plan size at the same set centre and zoom level, with the frame to go with it. */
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
    // Grabbing stops everything, even halfway to another field.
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

  /**
   * The mouse wheel zooms about the pointer, swiping on the trackpad pans, pinching (Ctrl + wheel) zooms
   * continuously.
   */
  wheel(input: WheelInput & { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }, at: Point, now: number): void {
    this.#advance(now);
    this.#wheel = wheelSource(input, now, this.#wheel);
    const { deltaX, deltaY, shiftKey } = input;
    const unit = input.deltaMode === 0 ? 1 : WHEEL_LINE;
    if (input.ctrlKey || input.metaKey) {
      this.#spread(spreadFactor(deltaY), at);
    } else if (this.#wheel.mouse && !shiftKey) {
      // The browser combines fast turning into several notches.
      const notches = Math.max(1, Math.round(Math.abs(input.wheelDeltaY ?? 0) / 120));
      if (deltaY !== 0) this.zoom(-Math.sign(deltaY) * notches, at, now);
    } else if (shiftKey && deltaX === 0) {
      this.#shift(-deltaY * unit, 0);
    } else {
      this.#shift(-deltaX * unit, -deltaY * unit);
    }
  }

  /** Whole levels closer (> 0) or further away; `at: null` zooms about the frame centre. */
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
      // The snapping is undone in the process: at the end the set centre stands under the frame centre.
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

  /** Keyboard: by whole fields. A single row shifts half a field to the side, the next one back again. */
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

  /** Jump to a place, to the level closest to the scale. */
  show(target: GeoReference, now: number): void {
    const lattice = this.#ladder[this.#levelOf(worldPerMmOf(target))]!;
    this.#jump(lattice, lonLatToWorld(target.lon, target.lat), now);
  }

  /** Back to the initial excerpt. */
  reset(now: number): void {
    this.#jump(this.#start.lattice, this.#home, now);
  }

  /** Advances animations; true if it has to be redrawn. */
  update(now: number): boolean {
    this.#advance(now);
    const changed = this.#changed;
    this.#changed = false;
    return changed;
  }

  // ---------- Movement ----------

  /** Brings the map to the state of `now`. Every input calls this first, so the time before never counts. */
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

  /** Snaps to whole fields. */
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

  /** Shifts the map by pixels. A running zoom continues in the process. */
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

  /** Sets the scale of the running zoom. */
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

  // ---------- Computing ----------

  /** Pixels per millimetre at rest. */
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

  /** Scale that a running animation is heading for. */
  get #goal(): number {
    return this.#zoom?.to ?? this.#glide?.to.worldPerMm ?? this.#now.worldPerMm;
  }

  /** Nearest level of the ladder. */
  #levelOf(worldPerMm: number): number {
    const off = this.#ladder.map((l) => Math.abs(Math.log(l.worldPerMm / worldPerMm)));
    return off.indexOf(Math.min(...off));
  }

  #positionOf({ lattice, corner }: Excerpt): Position {
    return { ...middleOf(lattice, corner, this.#cols, this.#rows), worldPerMm: lattice.worldPerMm };
  }

  /** Excerpt of this level that is closest to the set centre and does not protrude beyond the map edge. */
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
    // Leeway for rounding; `+ 0` turns -0 into 0.
    return clamp(row, Math.ceil(rowAt(least) - 1e-6), Math.floor(rowAt(most) + 1e-6)) + 0;
  }

  /** Limits for the centre, so that the frame stays on the map. */
  #limits(worldPerMm: number): { least: number; most: number } {
    const { top, bottom } = this.#world;
    const half = Math.min((this.#height / 2) * worldPerMm, (bottom - top) / 2);
    return { least: Math.max(top + half, NORTH), most: Math.min(bottom - half, 1 - NORTH) };
  }
}
