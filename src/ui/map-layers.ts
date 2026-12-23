/**
 * Die fertigen Blöcke der Vorschau je Zoomstufe und ihre Bilder. Ein Bild entsteht erst, wenn es
 * gebraucht wird, und je Bildschirmbild nur, soweit die Zeit reicht; so bleibt das Schieben flüssig.
 * Beim Schieben werden nur fertige Bilder verrückt, Flüsse eingeschlossen.
 */
import { BLOCK_HEIGHT, BLOCK_WIDTH, blockKey, blockOf, blocksOf, indexInBlock, type BlockId, type BlockRange, type Lattice } from '../geo/live/grid.ts';
import type { Block } from '../geo/live/live-map.ts';
import { HEX_MM, HEX_RADIUS } from '../core/hex.ts';
import { blockShapes, riverShape } from '../render/block.ts';
import { RIVER_WIDTH } from '../render/scene.ts';
import { COLOR_STYLE } from '../render/style.ts';
import { paintShapes, tracePath, type Context } from './paint.ts';

/** Lage eines Gitters auf dem Bildschirm: Punkt = (x, y) + Millimeter · pxPerMm. */
export interface Placement {
  x: number;
  y: number;
  pxPerMm: number;
}

/** Überstand der Bilder in mm, damit Linien am Blockrand vollständig sind. */
const OVER = 1;
const KEEP_LEVELS = 4;
const KEEP_IMAGES = 260;

interface Entry {
  block: Block;
  image: ImageBitmap | null;
  /** Bildpunkte je Millimeter, mit denen `image` entstand. */
  scale: number;
  /** Ein Nachbar kam dazu, Umrisse, Schraffen und Flüsse am Rand stimmen noch nicht. */
  stale: boolean;
  rivers: Path2D;
}

export class BlockLayers {
  /** Zuletzt benutzte Stufe zuletzt. */
  readonly #levels = new Map<string, Map<string, Entry>>();
  readonly #forget: (lattice: string) => void;
  /** Zeichenfläche, auf der jedes Blockbild entsteht. */
  #canvas: OffscreenCanvas | null = null;
  #scale = 1;
  #images = 0;
  /** Gezeichnete Blockbilder, für den Messlauf. */
  rendered = 0;

  /** `forget` meldet verworfene Stufen, damit sie beim nächsten Mal wieder geschickt werden. */
  constructor(forget: (lattice: string) => void) {
    this.#forget = forget;
  }

  /** Bildpunkte je Millimeter der Blockbilder. */
  set scale(value: number) {
    if (value === this.#scale) return;
    this.#scale = value;
    for (const level of this.#levels.values()) for (const entry of level.values()) entry.stale = true;
  }

  add(lattice: string, block: Block): void {
    const level = this.#level(lattice);
    const rivers = new Path2D();
    tracePath(rivers, (riverShape(block.rivers) as { path: Parameters<typeof tracePath>[1] }).path);
    const old = level.get(blockKey(block));
    if (old) this.#drop(old);
    level.set(blockKey(block), { block, image: null, scale: this.#scale, stale: true, rivers });
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const near = (dx || dy) && level.get(blockKey({ x: block.x + dx, y: block.y + dy }));
        if (near) near.stale = true;
      }
    }
  }

  blockAt(lattice: string, id: BlockId): Block | undefined {
    return this.#levels.get(lattice)?.get(blockKey(id))?.block;
  }

  /** Ob jeder Block des Ausschnitts gezeichnet werden kann. */
  covers(lattice: string, range: BlockRange): boolean {
    const level = this.#levels.get(lattice);
    if (!level) return false;
    for (const id of blocksOf(range)) if (!level.get(blockKey(id))?.image) return false;
    return true;
  }

  clear(): void {
    for (const level of this.#levels.values()) for (const entry of level.values()) this.#drop(entry);
    this.#levels.clear();
  }

  #drop(entry: Entry): void {
    if (!entry.image) return;
    entry.image.close();
    entry.image = null;
    this.#images--;
  }

  /**
   * Zeichnet Gelände und Flüsse einer Stufe. Neue Blockbilder entstehen bis `deadline`
   * (`performance.now`); `true`, solange noch welche fehlen. `snap` sind die Bildpunkte je
   * CSS-Punkt, um in Ruhe scharf zu zeichnen.
   */
  draw(context: Context, lattice: Lattice, range: BlockRange, at: Placement, deadline: number, snap: number | null): boolean {
    const level = this.#levels.get(lattice.id);
    if (!level) return false;
    this.#touch(lattice.id, level);
    const entries: [BlockId, Entry][] = [];
    for (const id of blocksOf(range)) {
      const entry = level.get(blockKey(id));
      if (entry) entries.push([id, entry]);
    }
    let pending = false;
    // Fehlende Bilder vor veralteten.
    for (const missing of [true, false]) {
      for (const [, entry] of entries) {
        if (!entry.stale || !entry.image !== missing) continue;
        if (performance.now() >= deadline) pending = true;
        else this.#render(level, entry);
      }
    }
    const round = (value: number) => (snap ? Math.round(value * snap) / snap : value);
    for (const [{ x, y }, { image, scale }] of entries) {
      if (!image) continue;
      const k = at.pxPerMm / scale;
      context.drawImage(
        image,
        round(at.x + (x * BLOCK_WIDTH - OVER) * at.pxPerMm),
        round(at.y + (y * BLOCK_HEIGHT - OVER) * at.pxPerMm),
        image.width * k,
        image.height * k,
      );
    }
    return pending;
  }

  #render(level: Map<string, Entry>, entry: Entry): void {
    const { x, y } = entry.block;
    const scale = this.#scale;
    const width = Math.ceil((BLOCK_WIDTH + HEX_MM / 2 + 2 * OVER) * scale);
    const height = Math.ceil((BLOCK_HEIGHT + HEX_RADIUS / 2 + 2 * OVER) * scale);
    const canvas = (this.#canvas ??= new OffscreenCanvas(width, height));
    if (canvas.width !== width || canvas.height !== height) [canvas.width, canvas.height] = [width, height];
    // Ohne Grafikkarte gezeichnet: Sie braucht für Tausende kurze Striche lange und meldet sich erst
    // nachher, dann griffe die Frist je Bildschirmbild nicht.
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, width, height);
    context.setTransform(scale, 0, 0, scale, (OVER - x * BLOCK_WIDTH) * scale, (OVER - y * BLOCK_HEIGHT) * scale);
    const terrain = (col: number, row: number) =>
      level.get(blockKey(blockOf({ col, row })))?.block.terrain[indexInBlock({ col, row })];
    paintShapes(context, blockShapes(entry.block, terrain));
    // Flüsse liegen über dem Gelände. Die der Nachbarn gehören dazu, sonst deckte dieses Bild sie zu.
    context.strokeStyle = COLOR_STYLE.river;
    context.lineWidth = RIVER_WIDTH;
    context.lineCap = context.lineJoin = 'round';
    context.setLineDash([]);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const near = level.get(blockKey({ x: x + dx, y: y + dy }));
        if (near) context.stroke(near.rivers);
      }
    }
    this.#drop(entry);
    entry.image = canvas.transferToImageBitmap();
    entry.scale = scale;
    entry.stale = false;
    this.#images++;
    this.rendered++;
  }

  #level(lattice: string): Map<string, Entry> {
    let level = this.#levels.get(lattice);
    if (level) return level;
    level = new Map();
    this.#levels.set(lattice, level);
    for (const [id, old] of this.#levels) {
      if (this.#levels.size <= KEEP_LEVELS) break;
      for (const entry of old.values()) this.#drop(entry);
      this.#levels.delete(id);
      this.#forget(id);
    }
    return level;
  }

  #touch(lattice: string, level: Map<string, Entry>): void {
    this.#levels.delete(lattice);
    this.#levels.set(lattice, level);
  }

  /** Zu viele Bilder: die außerhalb des Ausschnitts verwerfen; die Blöcke selbst bleiben. */
  trim(shown: string, { from, to }: BlockRange): void {
    if (this.#images <= KEEP_IMAGES) return;
    for (const [id, level] of this.#levels) {
      for (const entry of level.values()) {
        const { x, y } = entry.block;
        if (!entry.image || (id === shown && x >= from.x && x <= to.x && y >= from.y && y <= to.y)) continue;
        this.#drop(entry);
        entry.stale = true;
        if (this.#images <= KEEP_IMAGES) return;
      }
    }
  }
}
