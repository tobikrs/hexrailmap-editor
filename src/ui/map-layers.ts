/**
 * The finished blocks of the preview per zoom level and their images. An image is only created when it is
 * needed, and per screen frame only as far as the time allows; this keeps panning smooth. While panning only
 * finished images are moved, rivers included. New images fade in, which also covers the change of zoom level
 * softly.
 */
import {
  BLOCK_FIELDS,
  BLOCK_HEIGHT,
  BLOCK_WIDTH,
  blockKey,
  blockOf,
  blocksOf,
  fieldInBlock,
  indexInBlock,
  type BlockId,
  type BlockRange,
  type Lattice,
} from '../geo/live/grid.ts';
import type { Block } from '../geo/live/live-map.ts';
import { fieldVertices, HEX_MM, HEX_RADIUS, vertexPoint } from '../core/hex.ts';
import { blockShapes, borderShape, riverShape } from '../render/block.ts';
import { RIVER_WIDTH } from '../render/scene.ts';
import { polygon } from '../render/shapes.ts';
import { COLOR_STYLE } from '../render/style.ts';
import type { FrameBox } from './map-camera.ts';
import { paintShapes, tracePath, type Context } from './paint.ts';

/** Position of a grid on the screen: point = (x, y) + millimetres · pxPerMm. */
export interface Placement {
  x: number;
  y: number;
  pxPerMm: number;
}

/** Overhang of the images in mm, so that lines at the block edge are complete. */
const OVER = 1;
const KEEP_LEVELS = 4;
const KEEP_IMAGES = 260;
/** This long a new block image fades in, in ms. */
export const FADE_IN = 260;
const BLANK_FILL = '#ffffff';
const BLANK_LINE = '#d9d9e1';

interface Entry {
  block: Block;
  image: ImageBitmap | null;
  /** Pixels per millimetre with which `image` was created. */
  scale: number;
  /** A neighbour was added, outlines, hachures and rivers at the edge are not right yet. */
  stale: boolean;
  /** Since when the block is visible (`performance.now`), for fading in. */
  since: number | null;
  rivers: Path2D;
  borders: Path2D;
  pen: Pen;
  /**
   * Computed with old settings: the image stays until the new block is there, for the plan it does not count.
   */
  expired: boolean;
}

/** Stroke of the border at this zoom level. */
export interface Pen {
  width: number;
  color: string;
}

export class BlockLayers {
  /** Level used last comes last. */
  readonly #levels = new Map<string, Map<string, Entry>>();
  readonly #forget: (lattice: string) => void;
  /** Drawing area on which every block image is created. */
  #canvas: OffscreenCanvas | null = null;
  #scale = 1;
  #images = 0;
  /** Block images drawn, for the measuring run. */
  rendered = 0;
  /** Whether new images fade in; not if the system wants less motion. */
  fade = true;
  /** Empty field grid of a block, for everything still to come. */
  #blank: { scale: number; image: ImageBitmap } | null = null;

  /** `forget` reports discarded levels, so that they are sent again next time. */
  constructor(forget: (lattice: string) => void) {
    this.#forget = forget;
  }

  /** Pixels per millimetre of the block images. */
  set scale(value: number) {
    if (value === this.#scale) return;
    this.#scale = value;
    for (const level of this.#levels.values()) for (const entry of level.values()) entry.stale = true;
  }

  add(lattice: string, block: Block, pen: Pen): void {
    const level = this.#level(lattice);
    const old = level.get(blockKey(block));
    // The previous image stays until the new one is drawn, otherwise there would briefly be a gap.
    level.set(blockKey(block), {
      block,
      image: old?.image ?? null,
      scale: old?.image ? old.scale : this.#scale,
      stale: true,
      since: old?.since ?? null,
      rivers: trace(riverShape(block.rivers)),
      borders: trace(borderShape(block, pen)),
      pen,
      expired: false,
    });
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const near = (dx || dy) && level.get(blockKey({ x: block.x + dx, y: block.y + dy }));
        if (near) near.stale = true;
      }
    }
  }

  /** The valid block, for the finished plan. */
  blockAt(lattice: string, id: BlockId): Block | undefined {
    const entry = this.#levels.get(lattice)?.get(blockKey(id));
    return entry && !entry.expired ? entry.block : undefined;
  }

  /**
   * The settings have changed: what is visible on this level stays until the new block arrives. Everything
   * covered is dropped, otherwise it would appear later with old settings.
   */
  expire(shown: string, { from, to }: BlockRange): void {
    for (const [id, level] of this.#levels) {
      for (const [key, entry] of level) {
        const { x, y } = entry.block;
        if (id === shown && entry.image && x >= from.x && x <= to.x && y >= from.y && y <= to.y) entry.expired = true;
        else {
          this.#drop(entry);
          level.delete(key);
        }
      }
      if (level.size === 0) this.#levels.delete(id);
    }
  }

  /** Whether every block of the excerpt is drawn opaquely. */
  covers(lattice: string, range: BlockRange, now: number): boolean {
    const level = this.#levels.get(lattice);
    if (!level) return false;
    for (const id of blocksOf(range)) if (this.#opacity(level.get(blockKey(id)), now) < 1) return false;
    return true;
  }

  /** Opacity of a block: 0 without an image, 1 as soon as it has faded in. */
  #opacity(entry: Entry | undefined, now: number): number {
    if (!entry?.image || entry.since === null) return 0;
    return this.fade ? Math.min(1, Math.max(0, now - entry.since) / FADE_IN) : 1;
  }

  /**
   * Pale field grid where no block covers yet. Returns the tiles of these places, without overhang, so that
   * they do not overlap.
   */
  blanks(context: Context, lattice: Lattice, range: BlockRange, at: Placement, now: number): FrameBox[] {
    const holes: FrameBox[] = [];
    const [width, height] = [BLOCK_WIDTH * at.pxPerMm, BLOCK_HEIGHT * at.pxPerMm];
    const level = this.#levels.get(lattice.id);
    const { scale, image } = this.#blankImage();
    const k = at.pxPerMm / scale;
    context.globalAlpha = 0.55;
    for (const id of blocksOf(range)) {
      if (this.#opacity(level?.get(blockKey(id)), now) >= 1) continue;
      const x = at.x + (id.x * BLOCK_WIDTH - OVER) * at.pxPerMm;
      const y = at.y + (id.y * BLOCK_HEIGHT - OVER) * at.pxPerMm;
      context.drawImage(image, x, y, image.width * k, image.height * k);
      holes.push({ x: x + OVER * at.pxPerMm, y: y + OVER * at.pxPerMm, width, height });
    }
    context.globalAlpha = 1;
    return holes;
  }

  #blankImage(): { scale: number; image: ImageBitmap } {
    const scale = this.#scale;
    if (this.#blank?.scale === scale) return this.#blank;
    this.#blank?.image.close();
    const [width, height] = this.#size();
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d')!;
    context.setTransform(scale, 0, 0, scale, OVER * scale, OVER * scale);
    for (let i = 0; i < BLOCK_FIELDS; i++) {
      const { col, row } = fieldInBlock({ x: 0, y: 0 }, i);
      tracePath(context, polygon(fieldVertices(col, row).map(vertexPoint)));
    }
    context.fillStyle = BLANK_FILL;
    context.fill();
    context.strokeStyle = BLANK_LINE;
    context.lineWidth = 0.3;
    context.stroke();
    return (this.#blank = { scale, image: canvas.transferToImageBitmap() });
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
   * Draws terrain and rivers of a level at time `now`. New block images are created until `deadline`
   * (`performance.now`); `true` while some are still missing or fading in. `snap` is the pixels per CSS
   * point, to draw sharply at rest.
   */
  draw(context: Context, lattice: Lattice, range: BlockRange, at: Placement, deadline: number, snap: number | null, now: number): boolean {
    const level = this.#levels.get(lattice.id);
    if (!level) return false;
    this.#touch(lattice.id, level);
    const entries: [BlockId, Entry][] = [];
    for (const id of blocksOf(range)) {
      const entry = level.get(blockKey(id));
      if (entry) entries.push([id, entry]);
    }
    let pending = false;
    // Missing images before outdated ones.
    for (const missing of [true, false]) {
      for (const [, entry] of entries) {
        if (!entry.stale || !entry.image !== missing) continue;
        if (performance.now() >= deadline) pending = true;
        else this.#render(level, entry);
      }
    }
    const round = (value: number) => (snap ? Math.round(value * snap) / snap : value);
    for (const [{ x, y }, entry] of entries) {
      const { image, scale } = entry;
      if (!image) continue;
      const k = at.pxPerMm / scale;
      const opacity = this.#opacity(entry, now);
      if (opacity < 1) pending = true;
      context.globalAlpha = opacity;
      context.drawImage(
        image,
        round(at.x + (x * BLOCK_WIDTH - OVER) * at.pxPerMm),
        round(at.y + (y * BLOCK_HEIGHT - OVER) * at.pxPerMm),
        image.width * k,
        image.height * k,
      );
    }
    context.globalAlpha = 1;
    return pending;
  }

  /** Size of a block image in pixels. */
  #size(): [number, number] {
    const scale = this.#scale;
    return [Math.ceil((BLOCK_WIDTH + HEX_MM / 2 + 2 * OVER) * scale), Math.ceil((BLOCK_HEIGHT + HEX_RADIUS / 2 + 2 * OVER) * scale)];
  }

  #render(level: Map<string, Entry>, entry: Entry): void {
    const { x, y } = entry.block;
    const scale = this.#scale;
    const [width, height] = this.#size();
    const canvas = (this.#canvas ??= new OffscreenCanvas(width, height));
    if (canvas.width !== width || canvas.height !== height) [canvas.width, canvas.height] = [width, height];
    // Drawn without the graphics card: it takes long for thousands of short strokes and only reports
    // afterwards, then the deadline per screen frame would not work.
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, width, height);
    context.setTransform(scale, 0, 0, scale, (OVER - x * BLOCK_WIDTH) * scale, (OVER - y * BLOCK_HEIGHT) * scale);
    const terrain = (col: number, row: number) =>
      level.get(blockKey(blockOf({ col, row })))?.block.terrain[indexInBlock({ col, row })];
    paintShapes(context, blockShapes(entry.block, terrain));
    // Rivers lie above the terrain. Those of the neighbours belong to it, otherwise this image would cover
    // them.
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
    // Borders lie above, those of the neighbours too.
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const near = level.get(blockKey({ x: x + dx, y: y + dy }));
        if (!near) continue;
        context.strokeStyle = near.pen.color;
        context.lineWidth = near.pen.width;
        context.stroke(near.borders);
      }
    }
    this.#drop(entry);
    entry.image = canvas.transferToImageBitmap();
    entry.scale = scale;
    entry.stale = false;
    entry.since ??= performance.now();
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

  /** Too many images: discard those outside the excerpt; the blocks themselves stay. */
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

const trace = (shape: ReturnType<typeof riverShape>): Path2D => {
  const path = new Path2D();
  tracePath(path, (shape as { path: Parameters<typeof tracePath>[1] }).path);
  return path;
};
