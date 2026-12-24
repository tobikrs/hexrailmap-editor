/**
 * Connects camera, preview worker, plan worker and drawing area in map mode. The user interface calls `frame`
 * per screen frame and reads the state.
 */
import { BOTH_DOWN, ELEVATION_DOWN, MAP_DOWN } from '../geo/services.ts';
import { boardSize, HEX_RADIUS, type Point } from '../core/hex.ts';
import type { Plan } from '../core/plan.ts';
import { BLOCK_HEIGHT, blocksIn, metersAt, type BlockRange, type Lattice } from '../geo/live/grid.ts';
import type { Stats } from '../geo/generate/index.ts';
import { DEFAULT_OPTIONS, type GenerateOptions } from '../geo/generate/types.ts';
import { planPart } from '../geo/live/plan.ts';
import type { PlanMessage, PlanRequest } from '../geo/live/plan-worker.ts';
import type { CountryChoice, LiveMessage, PlanArea } from '../geo/live/preview.ts';
import type { TileStats } from '../geo/live/tile-store.ts';
import type { CountriesMessage, LiveRequest } from '../geo/live/worker.ts';
import { borderPen } from '../render/scene.ts';
import { COLOR_STYLE } from '../render/style.ts';
import { excerptKey, type Excerpt, type FrameBox, type MapCamera } from './map-camera.ts';
import { BlockLayers, FADE_IN } from './map-layers.ts';
import type { PlanImages } from './plan-worker.ts';

/** Finished plan for an excerpt. */
export interface Settled {
  id: number;
  key: string;
  excerpt: Excerpt;
  plan: Plan;
  notes: string[];
  stats: Stats;
  /** The settings it was made with. */
  options: Readonly<GenerateOptions>;
  image: PlanImages;
  /** Since when it is visible, for fading in. */
  since: number;
}

export type MapState = 'moving' | 'loading' | 'computing' | 'ready' | 'error';

export interface Screen {
  width: number;
  height: number;
  /** Pixels per CSS point. */
  dpr: number;
}

/** This long a new plan fades in, in ms. */
const FADE = 220;
/** Computing time per frame for new block images in ms. */
const BUDGET = 7;
/** Beat of the frame and of one pass of the shimmer in ms. */
const BEAT = 2000;
const SHIMMER = 1800;

export class MapSession {
  status = $state<MapState>('loading');
  /** Why it does not go on, otherwise empty. */
  problem = $state('');
  settled = $state.raw<Settled | null>(null);

  readonly camera: MapCamera;
  cols: number;
  rows: number;
  /** Time per block in the worker in ms, for the measuring display. */
  blockTimes: number[] = [];
  /** Time per drawn screen frame in ms; only collected while the measuring run is going. */
  drawTimes: number[] | null = null;
  /** While finger or mouse holds the map, nothing pulses. */
  held = false;

  readonly #layers = new BlockLayers((lattice) => this.#send({ type: 'forget', lattice }));
  #live: Worker | null = null;
  #planner: Worker | null = null;
  #screen: Screen = { width: 0, height: 0, dpr: 1 };
  #box: FrameBox = { x: 0, y: 0, width: 0, height: 0 };
  #options = $state.raw<GenerateOptions>(DEFAULT_OPTIONS);
  readonly #questions = new Map<number, (countries: CountryChoice[] | null) => void>();
  #questionCount = 0;
  #asked = '';
  /** Number of the valid blocks, see `View.version`. */
  #version = 0;
  #job: { id: number; key: string; excerpt: Excerpt; options: GenerateOptions } | null = null;
  #jobs = 0;
  #previous: Settled | null = null;
  #previewError = '';
  /** A worker that failed, with the event's message; nothing that the other one reports afterwards undoes it. */
  #dead = '';
  /** Technical side of the preview error, empty if a service is at fault. */
  #previewDetail = '';
  /** Technical side of `problem` if it is a fault of the app and no silent service; then it can be reported. */
  fault = $state('');
  #planError: { key: string; message: string; detail?: string } | null = null;
  #missing = 0;
  /** Last level whose images were complete; lies under the new one until that one is. */
  #under: Lattice | null = null;
  /** Current and previous zoom level and when it was changed. */
  #shown = '';
  #left = '';
  #switched = 0;
  #dirty = true;
  #glow = 0;
  #glowAt = 0;
  readonly #calm: boolean;

  constructor(camera: MapCamera, cols: number, rows: number, calm: boolean) {
    this.camera = camera;
    this.cols = cols;
    this.rows = rows;
    this.#calm = calm;
    this.#layers.fade = !calm;
    this.start();
  }

  /**
   * The finished plan for what now lies under the frame, otherwise `null`. `status` lags behind this by up to
   * one frame: right after an input it still holds the old state.
   */
  get current(): Settled | null {
    const fits = !this.camera.moving && this.settled?.key === this.#key();
    return fits ? this.settled : null;
  }

  /** Home countries (`CountryChoice.id`), all other land is abroad; `null` or empty: nothing abroad. */
  get home(): readonly string[] | null {
    return this.#options.home;
  }
  set home(home: readonly string[] | null) {
    this.change({ home });
  }

  /** Settings for preview and finished plan; they are changed with `change`. */
  get options(): Readonly<GenerateOptions> {
    return this.#options;
  }

  /**
   * Changes single settings, even in arbitrarily quick succession: computation uses the state at the next
   * screen frame, whatever is still running then lapses.
   */
  change(changes: Partial<GenerateOptions>): void {
    const old = this.#options;
    const next = { ...old, ...changes };
    next.home = next.home?.length ? [...next.home] : null;
    const differs = (keys: readonly (keyof GenerateOptions)[]) => keys.some((key) => String(next[key]) !== String(old[key]));
    if (!differs(Object.keys(DEFAULT_OPTIONS) as (keyof GenerateOptions)[])) return;
    this.#options = next;
    // Everything else only affects the finished plan, the surroundings stay.
    if (differs(['home', 'hillDensity', 'riverDensity'])) this.#discard();
    this.retry();
    this.#dirty = true;
  }

  /**
   * Declare all blocks invalid, visible ones stay until replaced. The new number tells the worker and sorts
   * out what is still on its way.
   */
  #discard(): void {
    if (this.#screen.width > 0) {
      this.#layers.expire(this.camera.lattice.id, this.camera.visibleBlocks(this.#screen));
    } else this.#layers.clear();
    this.#version++;
    this.#under = null;
    this.#asked = '';
    this.#dirty = true;
  }

  /**
   * Countries under the frame or in `area` that are available as home; `null` if they could not be loaded.
   */
  countries(area: PlanArea = { ...this.camera.excerpt, cols: this.cols, rows: this.rows }): Promise<CountryChoice[] | null> {
    if (!this.#live) return Promise.resolve(null);
    const id = ++this.#questionCount;
    this.#send({ type: 'countries', id, area });
    return new Promise((resolve) => this.#questions.set(id, resolve));
  }

  /** Block images drawn so far. */
  get blockImages(): number {
    return this.#layers.rendered;
  }

  /** Wherever one looks there is a block, even if it may still be the old one. */
  get covered(): boolean {
    return this.#layers.covers(this.camera.lattice.id, this.camera.visibleBlocks(this.#screen), performance.now());
  }

  /** The preview has sent everything that is visible. */
  get loaded(): boolean {
    return this.#asked !== '' && this.#missing === 0;
  }

  start(): void {
    const live = (this.#live = new Worker(new URL('./live-worker.ts', import.meta.url), { type: 'module' }));
    const planner = (this.#planner = new Worker(new URL('./plan-worker.ts', import.meta.url), { type: 'module' }));
    const { port1, port2 } = new MessageChannel();
    live.postMessage({ type: 'files' } satisfies LiveRequest, [port1]);
    planner.postMessage({ type: 'files' } satisfies PlanRequest, [port2]);
    live.onmessage = ({ data }: MessageEvent<LiveMessage | CountriesMessage>) => this.#preview(data);
    planner.onmessage = ({ data }: MessageEvent<PlanMessage<PlanImages>>) => this.#plan(data);
    live.onerror = planner.onerror = (event) => {
      console.warn('Worker ausgefallen', event.message);
      this.#dead = event.message || 'worker failed';
    };
  }

  stop(): void {
    this.#live?.terminate();
    this.#planner?.terminate();
    this.#live = this.#planner = null;
    this.#dead = '';
    for (const answer of this.#questions.values()) answer(null);
    this.#questions.clear();
  }

  /** Discard everything and compute anew, for comparable measurements. */
  restart(): void {
    this.stop();
    this.#discard();
    this.#layers.clear();
    this.#job = this.#previous = null;
    this.settled = null;
    this.#planError = null;
    this.#previewError = this.#previewDetail = '';
    this.blockTimes = [];
    this.start();
  }

  /** Try again after an error. */
  retry(): void {
    this.#asked = '';
    this.#planError = null;
    this.#previewError = this.#previewDetail = '';
  }

  /** Other plan size; afterwards `resize` with the new frame. The blocks stay, they do not depend on it. */
  resizePlan(cols: number, rows: number, box: FrameBox): void {
    this.cols = cols;
    this.rows = rows;
    this.camera.resizePlan(cols, rows, box, performance.now());
    this.#asked = '';
  }

  resize(screen: Screen, box: FrameBox): void {
    this.#screen = screen;
    this.#box = box;
    this.camera.resize(box);
    const pxPerMm = this.#pxPerMm();
    this.#layers.scale = pxPerMm;
    if (this.settled) this.#order({ type: 'draw', pxPerMm });
    this.#dirty = true;
  }

  /** One screen frame: advance movement, trigger computations, draw. */
  frame(now: number, context: CanvasRenderingContext2D): void {
    if (this.#screen.width === 0) return;
    if (this.camera.update(now)) this.#dirty = true;
    const lattice = this.camera.lattice;
    const range = this.camera.visibleBlocks(this.#screen);
    this.#ask(lattice, range);
    this.#compute();
    this.#report();
    this.#draw(now, context, lattice, range);
  }

  /** Identifier of the plan under the frame: excerpt and settings. */
  #key(): string {
    return `${excerptKey(this.camera.excerpt)}|${this.cols}x${this.rows}|${JSON.stringify(this.#options)}`;
  }

  #pxPerMm(): number {
    return (this.#box.width / boardSize(this.cols, this.rows).width) * this.#screen.dpr;
  }

  #send(message: LiveRequest): void {
    this.#live?.postMessage(message);
  }

  #order(message: PlanRequest): void {
    this.#planner?.postMessage(message);
  }

  #ask(lattice: Lattice, range: BlockRange): void {
    const asked = `${lattice.id}|${range.from.x},${range.from.y},${range.to.x},${range.to.y}`;
    if (asked === this.#asked) return;
    this.#asked = asked;
    this.#missing = 1;
    this.#previewError = this.#previewDetail = '';
    const { home, hillDensity, riverDensity } = this.#options;
    this.#send({ type: 'show', view: { lattice, ...range, home, hillDensity, riverDensity, version: this.#version } });
  }

  #preview(message: LiveMessage | CountriesMessage): void {
    if (message.type === 'countries') {
      this.#questions.get(message.id)?.(message.countries);
      this.#questions.delete(message.id);
      return;
    }
    if (message.version !== this.#version) return;
    if (message.type === 'block') {
      const { lattice } = this.camera;
      // The strength depends on the scale, as in the finished plan.
      const geo = { lat: 0, lon: 0, metersPerField: metersAt(lattice, Math.round((message.block.y * BLOCK_HEIGHT) / ROW_MM)) };
      const { width, color } = borderPen({ geo }, COLOR_STYLE);
      this.#layers.add(message.lattice, message.block, { width, color });
      if (message.ms !== null) this.blockTimes.push(message.ms);
      this.#dirty = true;
      return;
    }
    if (message.lattice !== this.camera.lattice.id) return;
    this.#missing = message.missing;
    this.#previewError = message.error ? serviceProblem(message.tiles, message.error) : '';
    this.#previewDetail = message.error && message.tiles.failed === 0 ? message.error : '';
  }

  /** Request the finished plan as soon as the map stands still and the preview for it is there. */
  #compute(): void {
    const excerpt = this.camera.excerpt;
    const key = this.#key();
    if (this.#job && this.#job.key !== key) {
      this.#order({ type: 'stop' });
      this.#job = null;
    }
    if (this.#planError && this.#planError.key !== key) this.#planError = null;
    if (this.camera.moving || this.#job || this.#planError || this.settled?.key === key) return;
    const part = planPart(excerpt.lattice, excerpt.corner, this.cols, this.rows, (id) =>
      this.#layers.blockAt(excerpt.lattice.id, id),
    );
    if (!part) return;
    this.#job = { id: ++this.#jobs, key, excerpt, options: this.#options };
    this.#order({ type: 'plan', id: this.#job.id, part, options: this.#options, pxPerMm: this.#pxPerMm() });
  }

  #plan(message: PlanMessage<PlanImages>): void {
    if (message.type === 'error') {
      if (this.#job?.id !== message.id) return;
      const { message: text, detail } = message;
      this.#planError = { key: this.#job.key, message: text, ...(detail !== undefined && { detail }) };
      this.#job = null;
      return;
    }
    const { type: _, ...made } = message;
    if (this.#job?.id === made.id) {
      const { key, excerpt, options } = this.#job;
      if (this.#previous) close(this.#previous.image);
      this.#previous = this.settled;
      this.settled = { ...made, key, excerpt, options, since: performance.now() };
      this.#job = null;
    } else if (this.settled?.id === made.id) {
      // Redrawn, for instance after a change of size.
      close(this.settled.image);
      this.settled = { ...this.settled, image: made.image };
    } else {
      close(made.image);
      return;
    }
    this.#dirty = true;
  }

  #report(): void {
    const key = this.#key();
    const problem = this.#dead ? 'Die Berechnung ließ sich nicht starten.' : (this.#planError?.message ?? this.#previewError);
    const ready = this.settled?.key === key;
    this.problem = ready ? '' : problem;
    const detail = this.#dead || (this.#planError ? (this.#planError.detail ?? '') : this.#previewDetail);
    this.fault = ready ? '' : detail;
    this.status = this.camera.moving ? 'moving' : ready ? 'ready' : problem ? 'error' : this.#job ? 'computing' : 'loading';
  }

  #draw(now: number, context: CanvasRenderingContext2D, lattice: Lattice, range: BlockRange): void {
    // The frame pulses from release until the finished plan.
    const busy = !this.held && !this.problem && this.settled?.key !== this.#key();
    const dt = Math.min(50, now - this.#glowAt);
    this.#glowAt = now;
    const glow = busy ? Math.min(1, this.#glow + dt / 160) : Math.max(0, this.#glow - dt / 350);
    if (lattice.id !== this.#shown) {
      [this.#left, this.#shown] = [this.#shown, lattice.id];
      this.#switched = now;
    }
    // Something is still missing, and it is coming: then the placeholder grid comes alive.
    const waiting = !this.#calm && this.#missing > 0 && !this.#previewError;
    // A bit beyond the fade-in, so that the last image really covers.
    const fading = (this.settled !== null && now - this.settled.since < FADE + 100) || now - this.#switched < FADE_IN + 100;
    if (!this.#dirty && !fading && !waiting && glow === this.#glow && (glow === 0 || this.#calm)) return;
    this.#glow = glow;
    this.#dirty = false;
    const began = performance.now();

    const { width, height, dpr } = this.#screen;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.globalAlpha = 1;
    context.fillStyle = DESK;
    context.fillRect(0, 0, width, height);
    const snap = this.camera.moving ? null : dpr;
    const here = this.camera.placement(lattice);
    const holes = this.#layers.blanks(context, lattice, range, here, now);
    // Under the blocks: the light is only seen where something is still missing.
    if (waiting) this.#light(now, context, holes, WHITE, 0.85);
    if (this.#under && this.#under.id !== lattice.id && !this.#layers.covers(lattice.id, range, now)) {
      const [a, b] = [this.camera.toWorld({ x: 0, y: 0 }), this.camera.toWorld({ x: width, y: height })];
      const below = blocksIn(this.#under, { left: a.x, top: a.y, right: b.x, bottom: b.y });
      this.#layers.draw(context, this.#under, below, this.camera.placement(this.#under), 0, null, now);
    }
    if (this.#layers.draw(context, lattice, range, here, performance.now() + BUDGET, snap, now)) {
      this.#dirty = true;
    } else if (this.#layers.covers(lattice.id, range, now)) this.#under = lattice;
    this.#layers.trim(lattice.id, range);
    this.#drawPlan(now, context, lattice, snap);
    // Over the fields in the frame until the new plan is there. White would not be seen on flat land.
    if (this.#glow > 0 && !this.#calm) this.#light(now, context, [this.#box], BLUE, 0.11 * this.#glow);
    this.#drawFrame(now, context);
    this.drawTimes?.push(performance.now() - began);
  }

  /**
   * The last plan stays and moves with the map until the next one is finished. It shows its map rim only
   * while it lies exactly in the frame: beside it, the rim would stand as a pale strip on real fields.
   */
  #drawPlan(now: number, context: CanvasRenderingContext2D, lattice: Lattice, snap: number | null): void {
    const here = this.camera.moving ? '' : `${excerptKey(this.camera.excerpt)}|${this.cols}x${this.rows}`;
    const paint = (plan: Settled, alpha: number) => {
      const at = this.camera.planPlacement(plan.excerpt);
      // After a change of size, the old plan still lies underneath in its size.
      const size = boardSize(plan.plan.cols, plan.plan.rows);
      const round = (value: number) => (snap ? Math.round(value * snap) / snap : value);
      const image = `${excerptKey(plan.excerpt)}|${plan.plan.cols}x${plan.plan.rows}` === here ? plan.image.full : plan.image.bare;
      context.globalAlpha = alpha;
      context.drawImage(image, round(at.x), round(at.y), size.width * at.pxPerMm, size.height * at.pxPerMm);
      context.globalAlpha = 1;
    };
    if (!this.settled) return;
    if (this.settled.excerpt.lattice.id !== lattice.id) {
      // On a change of zoom level the old plan leaves softly instead of vanishing.
      const gone = this.#calm ? 1 : (now - this.#switched) / FADE_IN;
      if (gone < 1 && this.settled.excerpt.lattice.id === this.#left) paint(this.settled, 1 - Math.max(0, gone));
      return;
    }
    const age = this.#calm ? 1 : Math.min(1, (now - this.settled.since) / FADE);
    if (age < 1 && this.#previous?.excerpt.lattice.id === lattice.id) paint(this.#previous, 1);
    paint(this.settled, Math.max(0, age));
  }

  /**
   * A slanted strip of light that travels across the screen once per pass, here over `areas`. All see the
   * same strip. Only where it currently is gets filled: large gradients cost frame rate.
   */
  #light(now: number, context: CanvasRenderingContext2D, areas: readonly FrameBox[], color: string, strength: number): void {
    const { width, height } = this.#screen;
    const band = width * 0.3;
    // From the very top left to out past the very bottom right.
    const from = -1.12 * band + ((now / SHIMMER) % 1) * (width + SLANT * height + 1.12 * band);
    context.beginPath();
    for (const area of areas) {
      const left = Math.max(area.x, from - SLANT * (area.y + area.height));
      const right = Math.min(area.x + area.width, from + (1 + SLANT * SLANT) * band - SLANT * area.y);
      if (right > left) context.rect(left, area.y, right - left, area.height);
    }
    const light = context.createLinearGradient(from, 0, from + band, SLANT * band);
    light.addColorStop(0, `rgb(${color} / 0)`);
    light.addColorStop(0.5, `rgb(${color} / ${strength})`);
    light.addColorStop(1, `rgb(${color} / 0)`);
    context.fillStyle = light;
    context.fill();
  }

  /** Pale outside, clear inside, plus the blue frame. */
  #drawFrame(now: number, context: CanvasRenderingContext2D): void {
    const { width, height } = this.#screen;
    const { x, y, width: w, height: h } = this.#box;
    context.beginPath();
    context.rect(0, 0, width, height);
    context.rect(x, y, w, h);
    context.fillStyle = VEIL;
    context.fill('evenodd');
    context.lineJoin = 'miter';
    context.setLineDash([]);
    context.strokeStyle = '#ffffff';
    context.lineWidth = 6;
    context.strokeRect(x, y, w, h);
    context.strokeStyle = COLOR_STYLE.frame;
    context.lineWidth = 3;
    context.strokeRect(x, y, w, h);
    if (this.#glow === 0) return;
    // Only a quiet breathing; the line itself stays as it is.
    const beat = this.#calm ? 0.6 : 0.5 - 0.5 * Math.cos((now / BEAT) * 2 * Math.PI);
    context.save();
    context.lineJoin = 'round';
    for (const [line, alpha] of [[20, 0.11], [11, 0.17]] as const) {
      context.globalAlpha = this.#glow * alpha * (0.35 + 0.65 * beat);
      context.lineWidth = line;
      context.strokeRect(x, y, w, h);
    }
    if (!this.#calm) {
      // A bright strip runs around the frame.
      const around = 2 * (w + h);
      context.globalAlpha = this.#glow;
      context.lineCap = 'round';
      context.strokeStyle = GLEAM;
      context.lineWidth = 3;
      context.setLineDash([around * 0.09, around * 0.41]);
      context.lineDashOffset = -((now / 2600) % 1) * around;
      context.strokeRect(x, y, w, h);
    }
    context.restore();
  }
}

const close = ({ full, bare }: PlanImages): void => {
  full.close();
  bare.close();
};

const ROW_MM = 1.5 * HEX_RADIUS;
const DESK = '#e9e9ee';
const VEIL = 'rgb(240 240 243 / 0.58)';
const GLEAM = '#a9dcff';
/** Slant of the travelling light. */
const SLANT = 0.35;
/** Colour components of the travelling light. */
const WHITE = '255 255 255';
const BLUE = '22 104 197';

/** Which service is failing, in words. */
export function serviceProblem({ failed, failedHeights }: TileStats, fallback: string): string {
  if (failed === 0) return fallback;
  const who =
    failedHeights === failed
      ? ELEVATION_DOWN
      : failedHeights === 0
        ? MAP_DOWN
        : BOTH_DOWN;
  return `${who} Bitte die Internetverbindung prüfen.`;
}

/** Point on the drawing area for a pointer event. */
export const pointIn = (element: Element, event: { clientX: number; clientY: number }): Point => {
  const box = element.getBoundingClientRect();
  return { x: event.clientX - box.left, y: event.clientY - box.top };
};
