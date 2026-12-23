/**
 * Verbindet im Kartenmodus Kamera, Vorschau-Worker, Plan-Worker und Zeichenfläche. Die Oberfläche
 * ruft je Bildschirmbild `frame` auf und liest den Stand.
 */
import { boardSize, type Point } from '../core/hex.ts';
import type { Plan } from '../core/plan.ts';
import { blocksIn, type BlockRange, type Lattice } from '../geo/live/grid.ts';
import type { Stats } from '../geo/generate/index.ts';
import { planPart } from '../geo/live/plan.ts';
import type { PlanMessage, PlanRequest } from '../geo/live/plan-worker.ts';
import type { LiveMessage } from '../geo/live/preview.ts';
import type { TileStats } from '../geo/live/tile-store.ts';
import type { LiveRequest } from '../geo/live/worker.ts';
import { COLOR_STYLE } from '../render/style.ts';
import { excerptKey, type Excerpt, type FrameBox, type MapCamera } from './map-camera.ts';
import { BlockLayers } from './map-layers.ts';
import type { PlanImages } from './plan-worker.ts';

/** Fertiger Plan zu einem Ausschnitt. */
export interface Settled {
  id: number;
  key: string;
  excerpt: Excerpt;
  plan: Plan;
  notes: string[];
  stats: Stats;
  image: PlanImages;
  /** Seit wann er zu sehen ist, zum Einblenden. */
  since: number;
}

export type MapState = 'moving' | 'loading' | 'computing' | 'ready' | 'error';

export interface Screen {
  width: number;
  height: number;
  /** Bildpunkte je CSS-Punkt. */
  dpr: number;
}

/** So lange blendet ein neuer Plan ein, in ms. */
const FADE = 220;
/** Rechenzeit je Bild für neue Blockbilder in ms. */
const BUDGET = 7;

export class MapSession {
  status = $state<MapState>('loading');
  /** Warum es nicht weitergeht, sonst leer. */
  problem = $state('');
  settled = $state.raw<Settled | null>(null);

  readonly camera: MapCamera;
  readonly cols: number;
  readonly rows: number;
  /** Zeit je Block im Worker in ms, für die Messanzeige. */
  blockTimes: number[] = [];
  /** Zeit je gezeichnetem Bildschirmbild in ms; gesammelt wird nur, während der Messlauf fährt. */
  drawTimes: number[] | null = null;
  /** Solange der Finger oder die Maus die Karte hält, pulsiert nichts. */
  held = false;

  readonly #layers = new BlockLayers((lattice) => this.#send({ type: 'forget', lattice }));
  #live: Worker | null = null;
  #planner: Worker | null = null;
  #screen: Screen = { width: 0, height: 0, dpr: 1 };
  #box: FrameBox = { x: 0, y: 0, width: 0, height: 0 };
  #asked = '';
  #job: { id: number; key: string; excerpt: Excerpt } | null = null;
  #jobs = 0;
  #previous: Settled | null = null;
  #previewError = '';
  #planError: { key: string; message: string } | null = null;
  #missing = 0;
  /** Letzte Stufe, deren Bilder vollständig waren; liegt unter der neuen, bis diese es ist. */
  #under: Lattice | null = null;
  #dirty = true;
  #glow = 0;
  #glowAt = 0;
  readonly #calm: boolean;

  constructor(camera: MapCamera, cols: number, rows: number, calm: boolean) {
    this.camera = camera;
    this.cols = cols;
    this.rows = rows;
    this.#calm = calm;
    this.start();
  }

  /**
   * Der fertige Plan zu dem, was jetzt unter dem Rahmen liegt, sonst `null`. `status` hinkt dem um
   * bis zu ein Bild hinterher: Direkt nach einer Eingabe steht dort noch der alte Stand.
   */
  get current(): Settled | null {
    const fits = !this.camera.moving && this.settled?.key === excerptKey(this.camera.excerpt);
    return fits ? this.settled : null;
  }

  /** Bisher gezeichnete Blockbilder. */
  get blockImages(): number {
    return this.#layers.rendered;
  }

  /** Die Vorschau hat alles geschickt, was zu sehen ist. */
  get loaded(): boolean {
    return this.#asked !== '' && this.#missing === 0;
  }

  start(): void {
    const live = (this.#live = new Worker(new URL('./live-worker.ts', import.meta.url), { type: 'module' }));
    const planner = (this.#planner = new Worker(new URL('./plan-worker.ts', import.meta.url), { type: 'module' }));
    const { port1, port2 } = new MessageChannel();
    live.postMessage({ type: 'files' } satisfies LiveRequest, [port1]);
    planner.postMessage({ type: 'files' } satisfies PlanRequest, [port2]);
    live.onmessage = ({ data }: MessageEvent<LiveMessage>) => this.#preview(data);
    planner.onmessage = ({ data }: MessageEvent<PlanMessage<PlanImages>>) => this.#plan(data);
    live.onerror = planner.onerror = (event) => {
      console.warn('Worker ausgefallen', event.message);
      this.#previewError = 'Die Berechnung ließ sich nicht starten.';
    };
  }

  stop(): void {
    this.#live?.terminate();
    this.#planner?.terminate();
    this.#live = this.#planner = null;
  }

  /** Alles verwerfen und neu rechnen, für vergleichbare Messungen. */
  restart(): void {
    this.stop();
    this.#layers.clear();
    this.#asked = '';
    this.#job = this.#under = this.#previous = null;
    this.settled = null;
    this.#planError = null;
    this.#previewError = '';
    this.blockTimes = [];
    this.#dirty = true;
    this.start();
  }

  /** Nach einem Fehler noch einmal versuchen. */
  retry(): void {
    this.#asked = '';
    this.#planError = null;
    this.#previewError = '';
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

  /** Ein Bildschirmbild: Bewegung weiterführen, Rechnungen anstoßen, zeichnen. */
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
    this.#previewError = '';
    this.#send({ type: 'show', view: { lattice, ...range } });
  }

  #preview(message: LiveMessage): void {
    if (message.type === 'block') {
      this.#layers.add(message.lattice, message.block);
      if (message.ms !== null) this.blockTimes.push(message.ms);
      this.#dirty = true;
      return;
    }
    if (message.lattice !== this.camera.lattice.id) return;
    this.#missing = message.missing;
    this.#previewError = message.error ? serviceProblem(message.tiles, message.error) : '';
  }

  /** Den fertigen Plan verlangen, sobald die Karte steht und die Vorschau dafür da ist. */
  #compute(): void {
    const excerpt = this.camera.excerpt;
    const key = excerptKey(excerpt);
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
    this.#job = { id: ++this.#jobs, key, excerpt };
    this.#order({ type: 'plan', id: this.#job.id, part, pxPerMm: this.#pxPerMm() });
  }

  #plan(message: PlanMessage<PlanImages>): void {
    if (message.type === 'error') {
      if (this.#job?.id !== message.id) return;
      this.#planError = { key: this.#job.key, message: message.message };
      this.#job = null;
      return;
    }
    const { type: _, ...made } = message;
    if (this.#job?.id === made.id) {
      const { key, excerpt } = this.#job;
      if (this.#previous) close(this.#previous.image);
      this.#previous = this.settled;
      this.settled = { ...made, key, excerpt, since: performance.now() };
      this.#job = null;
    } else if (this.settled?.id === made.id) {
      // Neu gezeichnet, etwa nach einer Größenänderung.
      close(this.settled.image);
      this.settled = { ...this.settled, image: made.image };
    } else {
      close(made.image);
      return;
    }
    this.#dirty = true;
  }

  #report(): void {
    const key = excerptKey(this.camera.excerpt);
    const problem = this.#planError?.message ?? this.#previewError;
    const ready = this.settled?.key === key;
    this.problem = ready ? '' : problem;
    this.status = this.camera.moving ? 'moving' : ready ? 'ready' : problem ? 'error' : this.#job ? 'computing' : 'loading';
  }

  #draw(now: number, context: CanvasRenderingContext2D, lattice: Lattice, range: BlockRange): void {
    // Der Rahmen pulsiert vom Loslassen bis zum fertigen Plan.
    const busy = !this.held && !this.problem && this.settled?.key !== excerptKey(this.camera.excerpt);
    const dt = Math.min(50, now - this.#glowAt);
    this.#glowAt = now;
    const glow = busy ? Math.min(1, this.#glow + dt / 160) : Math.max(0, this.#glow - dt / 350);
    // Etwas über das Einblenden hinaus, damit das letzte Bild wirklich deckt.
    const fading = this.settled !== null && now - this.settled.since < FADE + 100;
    if (!this.#dirty && !fading && glow === this.#glow && (glow === 0 || this.#calm)) return;
    this.#glow = glow;
    this.#dirty = false;
    const began = performance.now();

    const { width, height, dpr } = this.#screen;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.globalAlpha = 1;
    context.fillStyle = DESK;
    context.fillRect(0, 0, width, height);
    const snap = this.camera.moving ? null : dpr;
    if (this.#under && this.#under.id !== lattice.id && !this.#layers.covers(lattice.id, range)) {
      const [a, b] = [this.camera.toWorld({ x: 0, y: 0 }), this.camera.toWorld({ x: width, y: height })];
      const below = blocksIn(this.#under, { left: a.x, top: a.y, right: b.x, bottom: b.y });
      this.#layers.draw(context, this.#under, below, this.camera.placement(this.#under), 0, null);
    }
    if (this.#layers.draw(context, lattice, range, this.camera.placement(lattice), performance.now() + BUDGET, snap)) {
      this.#dirty = true;
    } else if (this.#layers.covers(lattice.id, range)) this.#under = lattice;
    this.#layers.trim(lattice.id, range);
    this.#drawPlan(now, context, lattice, snap);
    this.#drawFrame(now, context);
    this.drawTimes?.push(performance.now() - began);
  }

  /**
   * Der letzte Plan bleibt liegen und wandert mit der Karte, bis der nächste fertig ist. Seinen
   * Kartenrand zeigt er nur, solange er genau im Rahmen liegt: Daneben stünde er als blasser Streifen
   * auf echten Feldern.
   */
  #drawPlan(now: number, context: CanvasRenderingContext2D, lattice: Lattice, snap: number | null): void {
    const size = boardSize(this.cols, this.rows);
    const here = this.camera.moving ? '' : excerptKey(this.camera.excerpt);
    const paint = (plan: Settled, alpha: number) => {
      if (plan.excerpt.lattice.id !== lattice.id) return;
      const at = this.camera.planPlacement(plan.excerpt);
      const round = (value: number) => (snap ? Math.round(value * snap) / snap : value);
      const image = plan.key === here ? plan.image.full : plan.image.bare;
      context.globalAlpha = alpha;
      context.drawImage(image, round(at.x), round(at.y), size.width * at.pxPerMm, size.height * at.pxPerMm);
      context.globalAlpha = 1;
    };
    if (!this.settled) return;
    const age = this.#calm ? 1 : Math.min(1, (now - this.settled.since) / FADE);
    if (age < 1 && this.#previous) paint(this.#previous, 1);
    paint(this.settled, Math.max(0, age));
  }

  /** Außen blass, innen klar, dazu der blaue Rahmen. */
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
    const beat = this.#calm ? 0.6 : 0.5 - 0.5 * Math.cos((now / 1100) * 2 * Math.PI);
    context.save();
    context.lineJoin = 'round';
    for (const [line, alpha] of [[58, 0.16], [36, 0.22], [18, 0.4]] as const) {
      context.globalAlpha = this.#glow * alpha * (0.2 + 0.8 * beat);
      context.lineWidth = line * (0.45 + 0.55 * beat);
      context.strokeRect(x, y, w, h);
    }
    context.globalAlpha = this.#glow;
    context.lineWidth = 3 + 5 * beat;
    context.strokeRect(x, y, w, h);
    if (!this.#calm) {
      // Ein heller Streifen läuft um den Rahmen.
      const around = 2 * (w + h);
      context.lineCap = 'round';
      context.strokeStyle = GLEAM;
      context.lineWidth = 5;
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

const DESK = '#e9e9ee';
const VEIL = 'rgb(240 240 243 / 0.58)';
const GLEAM = '#a9dcff';

/** Welcher Dienst ausfällt, in Worten. */
export function serviceProblem({ failed, failedHeights }: TileStats, fallback: string): string {
  if (failed === 0) return fallback;
  const who =
    failedHeights === failed
      ? 'Der Höhendienst antwortet nicht.'
      : failedHeights === 0
        ? 'Der Kartendienst OpenFreeMap antwortet nicht.'
        : 'Die Kartendienste antworten nicht.';
  return `${who} Bitte die Internetverbindung prüfen.`;
}

/** Punkt auf der Zeichenfläche zu einem Zeigerereignis. */
export const pointIn = (element: Element, event: { clientX: number; clientY: number }): Point => {
  const box = element.getBoundingClientRect();
  return { x: event.clientX - box.left, y: event.clientY - box.top };
};
