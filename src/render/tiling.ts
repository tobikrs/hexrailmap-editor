import { formatFor, PAPERS, type PaperSize } from '../core/formats.ts';
import { createPlan, type Plan } from '../core/plan.ts';
import { SHOP_COORDINATE_MM } from './scene.ts';
import { buildCanvas, buildSupplements, canvasSize } from './sheet.ts';
import { line, polygon, rect, textWidth, type Shape, type Sheet } from './shapes.ts';

export type Paper = 'A4' | PaperSize;
export const PAPER_SIZES: Record<Paper, readonly [short: number, long: number]> = {
  A4: [210, 297],
  A3: [297, 420],
  A2: [420, 594],
  A1: [594, 841],
};
export const MARGIN = 10;
/** A2 and A1 go to a print shop as one sheet and keep the wider border of the format list. */
export const paperMargin = (paper: Paper): number =>
  paper === 'A4' ? MARGIN : formatFor(paper, false).margin;
export const OVERLAP = 10;
/** Seitenzahl der verkleinerten Fassung. */
const FIT_PAGES: Record<Paper, number> = { A4: 2, A3: 1, A2: 1, A1: 1 };
const EPSILON = 1e-6;

export interface PrintOptions {
  paper: Paper;
  /** Karte so weit verkleinern, dass sie auf 1 × A3 bzw. 2 × A4 passt. */
  fit: boolean;
  inkSaving?: boolean;
  /** Beiblatt als letzte Seiten (A4 hoch), unabhängig vom Papier der Karte. */
  supplement?: boolean;
  coordinateSize?: number;
}

/** Aufteilung der Zeichenfläche auf Blätter. */
export interface PageLayout {
  paper: Paper;
  pageWidth: number;
  pageHeight: number;
  columns: number;
  rows: number;
  scale: number;
  /** Zeichenfläche: Karte und Streifen zusammen. */
  width: number;
  height: number;
}

export interface Tile {
  /** Ausschnitt der Zeichenfläche. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export const pageCount = (layout: PageLayout): number => layout.columns * layout.rows;

/** Bevorzugte Ausrichtung zuerst: A3 quer, A4 hochkant. */
function orientations(paper: Paper): [number, number][] {
  const [short, long] = PAPER_SIZES[paper];
  return paper === 'A4' ? [[short, long], [long, short]] : [[long, short], [short, long]];
}

/** Bedruckbare Länge von `count` überlappenden Blättern. */
const reach = (page: number, count: number, margin: number): number =>
  count * (page - 2 * margin) - (count - 1) * OVERLAP;

const sheetsFor = (length: number, page: number, margin: number): number => {
  let count = 1;
  while (reach(page, count, margin) < length - EPSILON) count++;
  return count;
};

export function layoutPages(plan: Plan, { paper, fit }: PrintOptions): PageLayout {
  const size = canvasSize(plan, 1);
  const margin = paperMargin(paper);
  const original = orientations(paper)
    .map(([pageWidth, pageHeight]): PageLayout => ({
      paper,
      pageWidth,
      pageHeight,
      columns: sheetsFor(size.width, pageWidth, margin),
      rows: sheetsFor(size.height, pageHeight, margin),
      scale: 1,
      ...size,
    }))
    .reduce((best, next) => (pageCount(next) < pageCount(best) ? next : best));
  const target = FIT_PAGES[paper];
  if (!fit || pageCount(original) <= target) return original;

  const candidates = orientations(paper).flatMap(([pageWidth, pageHeight]) =>
    (target === 1 ? [[1, 1]] : [[target, 1], [1, target]]).map(([columns, rows]): PageLayout => {
      const [width, height] = [reach(pageWidth, columns!, margin), reach(pageHeight, rows!, margin)];
      const scale = largestScale(plan, width, height);
      const fitted = canvasSize(plan, scale);
      return { paper, pageWidth, pageHeight, columns: columns!, rows: rows!, scale, ...fitted };
    }),
  );
  return candidates.reduce((best, next) => (next.scale > best.scale + EPSILON ? next : best));
}

/** The smallest paper a print shop can put the plan on as one sheet in original size. */
export function shopPaper(plan: Plan): PaperSize | null {
  return PAPERS.find((paper) => pageCount(layoutPages(plan, { paper, fit: false })) === 1) ?? null;
}

/**
 * For a plan too big for one A3 sheet: the smallest paper that holds it as one sheet in original
 * size, `null` if it fits A3 or nothing is big enough.
 */
export function singleSheetBeyondA3(plan: Plan): 'A2' | 'A1' | null {
  const paper = shopPaper(plan);
  return paper === 'A3' ? null : paper;
}

/** Größter Maßstab, bei dem Karte und Streifen in die Fläche passen (Bisektion). */
function largestScale(plan: Plan, width: number, height: number): number {
  let [low, high] = [0, 1];
  for (let i = 0; i < 40; i++) {
    const scale = (low + high) / 2;
    const size = canvasSize(plan, scale);
    if (size.width <= width && size.height <= height) low = scale;
    else high = scale;
  }
  return low;
}

/** Gleich große Ausschnitte, zeilenweise; Nachbarn überlappen sich um `OVERLAP`. */
export function tiles(layout: PageLayout): Tile[] {
  const width = (layout.width + (layout.columns - 1) * OVERLAP) / layout.columns;
  const height = (layout.height + (layout.rows - 1) * OVERLAP) / layout.rows;
  return Array.from({ length: pageCount(layout) }, (_, i) => ({
    x: (i % layout.columns) * (width - OVERLAP),
    y: Math.floor(i / layout.columns) * (height - OVERLAP),
    width,
    height,
  }));
}

/** Fertige Druckseiten in Millimetern. */
export function buildPages(plan: Plan, options: PrintOptions): Sheet[] {
  const layout = layoutPages(plan, options);
  const canvas = buildCanvas(plan, {
    scale: layout.scale,
    ...(options.inkSaving !== undefined && { inkSaving: options.inkSaving }),
    ...(options.coordinateSize !== undefined && { coordinateSize: options.coordinateSize }),
  });
  const { pageWidth, pageHeight } = layout;
  const map: Sheet[] = tiles(layout).map((tile, index) => {
    const x = (pageWidth - tile.width) / 2;
    const y = (pageHeight - tile.height) / 2;
    const single = pageCount(layout) === 1;
    const clip = rect(tile.x, tile.y, tile.width, tile.height);
    const content: Shape = {
      type: 'group',
      x: x - tile.x,
      y: y - tile.y,
      children: canvas.shapes,
      ...(!single && { clip }),
    };
    return {
      width: pageWidth,
      height: pageHeight,
      shapes: single ? [content] : [content, ...marks(plan, layout, index, x, y, tile)],
    };
  });
  if (!options.supplement) return map;
  return [...map, ...buildSupplements(plan, { inkSaving: options.inkSaving === true })];
}

export const DEFAULT_BLEED = 3;
export const MAX_BLEED = 20;

export interface ShopOptions {
  /** Added on every side; outside the final format there is only white paper. */
  bleed: number;
  inkSaving?: boolean;
}

/** A page of the final format, grown by the bleed. */
function withBleed(sheet: Sheet, bleed: number): Sheet {
  return {
    width: sheet.width + 2 * bleed,
    height: sheet.height + 2 * bleed,
    shapes: [{ type: 'group', x: bleed, y: bleed, children: sheet.shapes }],
    bleed,
  };
}

/** The map as one sheet for a print shop: no cut marks, no glue marks. */
export function buildShopSheet(plan: Plan, { bleed, inkSaving = false }: ShopOptions): Sheet {
  const paper = shopPaper(plan);
  if (!paper) throw new Error('Der Plan passt auf keinen Bogen.');
  const options = { paper, fit: false, inkSaving, coordinateSize: SHOP_COORDINATE_MM };
  return withBleed(buildPages(plan, options)[0]!, bleed);
}

export function buildShopSupplements(plan: Plan, { bleed, inkSaving = false }: ShopOptions): Sheet[] {
  return buildSupplements(plan, { inkSaving }).map((sheet) => withBleed(sheet, bleed));
}

const INK = '#222222';
const PALE = '#777777';

function marks(plan: Plan, layout: PageLayout, index: number, x: number, y: number, tile: Tile): Shape[] {
  const column = index % layout.columns;
  const row = Math.floor(index / layout.columns);
  const [x2, y2] = [x + tile.width, y + tile.height];
  const shapes: Shape[] = [];

  // Schnittmarken: kurze Striche außerhalb der vier Ecken.
  const cuts = [x, x2].flatMap((cx) => [
    ...line({ x: cx, y: y - 1 }, { x: cx, y: y - 5 }),
    ...line({ x: cx, y: y2 + 1 }, { x: cx, y: y2 + 5 }),
  ]);
  for (const cy of [y, y2]) {
    cuts.push(...line({ x: x - 1, y: cy }, { x: x - 5, y: cy }));
    cuts.push(...line({ x: x2 + 1, y: cy }, { x: x2 + 5, y: cy }));
  }
  shapes.push({ type: 'path', path: cuts, stroke: INK, width: 0.2, butt: true });

  // Klebekante: Bis hierher reicht das Blatt, das darüber geklebt wird.
  const pointer = (tipX: number, tipY: number, dx: number, dy: number): Shape => ({
    type: 'path',
    path: polygon([
      { x: tipX, y: tipY },
      { x: tipX + 2.4 * dx + 0.9 * dy, y: tipY + 2.4 * dy + 0.9 * dx },
      { x: tipX + 2.4 * dx - 0.9 * dy, y: tipY + 2.4 * dy - 0.9 * dx },
    ]),
    fill: INK,
  });
  if (column < layout.columns - 1) {
    const glue = x2 - OVERLAP;
    shapes.push(pointer(glue, y - 0.4, 0, -1), pointer(glue, y2 + 0.4, 0, 1));
    shapes.push({
      type: 'text', x: glue - 1.8, y: y - 1.2, text: `Klebekante für Seite ${index + 2}`,
      size: 2.1, font: 'medium', fill: INK, anchor: 'end',
    });
  }
  if (row < layout.rows - 1) {
    const glue = y2 - OVERLAP;
    shapes.push(pointer(x - 0.4, glue, -1, 0), pointer(x2 + 0.4, glue, 1, 0));
    // Upright in the left border, next to its pointer: there is no room to set it across.
    shapes.push({
      type: 'text', x: x - 1, y: glue - 1.8, text: `Klebekante für Seite ${index + 1 + layout.columns}`,
      size: 2.1, font: 'medium', fill: INK, turned: true,
    });
  }

  const page = `Seite ${index + 1} von ${pageCount(layout)}`;
  const size = 2.8;
  shapes.push(
    { type: 'text', x: x + 2, y: y - 1.8, text: page, size, font: 'bold', fill: INK },
    ...sketch(layout, index, x + 5 + textWidth(page, size, 'bold'), y - 5.4),
    {
      type: 'text', x: x + 2, y: y2 + 4, text: instruction(plan, layout, column, row, index),
      size: 2.1, font: 'medium', fill: INK,
    },
  );
  return shapes;
}

function instruction(plan: Plan, layout: PageLayout, column: number, row: number, index: number): string {
  const steps: string[] = [];
  if (column > 0) steps.push(`links abschneiden und auf die Klebekante von Seite ${index} kleben`);
  if (row > 0) {
    steps.push(`oben abschneiden und auf die Klebekante von Seite ${index + 1 - layout.columns} kleben`);
  }
  const text = steps.length ? `${steps.join(', ')}.` : 'Dieses Blatt liegt zuunterst.';
  return `${plan.title ? `${plan.title}: ` : ''}${text}`;
}

/** Lageskizze: alle Blätter klein, dieses ausgefüllt. */
function sketch(layout: PageLayout, index: number, x: number, y: number): Shape[] {
  const height = 4.2 / layout.rows;
  const width = Math.min(height * (layout.pageWidth / layout.pageHeight), 24 / layout.columns);
  return Array.from({ length: pageCount(layout) }, (_, i): Shape => ({
    type: 'path',
    path: rect(
      x + (i % layout.columns) * width,
      y + Math.floor(i / layout.columns) * height,
      width,
      height,
    ),
    fill: i === index ? INK : '#ffffff',
    stroke: PALE,
    width: 0.2,
  }));
}

/** Sheets a plan of this size takes in original size; the legend of an empty plan is assumed. */
export const sheetCount = (cols: number, rows: number, paper: Paper): number =>
  pageCount(layoutPages(createPlan(cols, rows), { paper, fit: false }));
