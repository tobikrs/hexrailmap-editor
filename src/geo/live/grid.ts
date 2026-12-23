/**
 * Sechseckgitter, das fest an der Welt liegt: Beim Verschieben behält jedes Feld seinen Ort. Jede
 * Zoomstufe hat ihr eigenes Gitter, gerechnet wird in Blöcken von 8 × 8 Feldern.
 */
import { boardSize, fieldAt, fieldCenter, HEX_MM, HEX_RADIUS, type Field, type Point } from '../../core/hex.ts';
import { nominalKm, parallelLength, projectionOf, toMm, toWorld, worldToLonLat, type Frame, type Projection, type Rect } from '../mercator.ts';

/** Felder je Block in beiden Richtungen; gerade, damit jeder Block gleich versetzte Reihen hat. */
export const BLOCK = 8;
export const BLOCK_FIELDS = BLOCK * BLOCK;
export const BLOCK_WIDTH = BLOCK * HEX_MM;
export const BLOCK_HEIGHT = BLOCK * 1.5 * HEX_RADIUS;

/** Ein Gitter: `origin` ist die linke obere Ecke von Feld 0,0, dazu der Maßstab. */
export interface Lattice extends Projection {
  id: string;
}

/** Vergrößerung von einer Zoomstufe zur nächsten. */
export const ZOOM_FACTOR = Math.SQRT2;

/** Gitter einer Zoomstufe. Höhere Stufen zeigen mehr Einzelheiten. */
export const latticeAt = (step: number): Lattice => ({
  id: `${step}`,
  origin: { x: 0, y: 0 },
  worldPerMm: ZOOM_FACTOR ** -step,
});

/** Zoomstufe, die dieser Feldbreite (km bei 50° Breite) am nächsten liegt. */
export const stepFor = (km: number): number => Math.round(-Math.log(km / nominalKm(1)) / Math.log(ZOOM_FACTOR));

/** Gitter eines vorhandenen Plans, dessen Maßstab zu keiner Stufe passt: Feld 0,0 ist sein erstes Feld. */
export function latticeOfPlan(frame: Frame): Lattice {
  const { origin, worldPerMm } = projectionOf(frame);
  return { id: `${worldPerMm}|${origin.x}|${origin.y}`, origin, worldPerMm };
}

/** Feldbreite in Metern in dieser Reihe. */
export function metersAt({ origin, worldPerMm }: Lattice, row: number): number {
  const { lat } = worldToLonLat({ x: 0, y: origin.y + fieldCenter(0, row).y * worldPerMm });
  return worldPerMm * HEX_MM * parallelLength(lat);
}

export interface BlockId {
  x: number;
  y: number;
}
/** Rechteck aus Blöcken, beide Enden eingeschlossen. */
export interface BlockRange {
  from: BlockId;
  to: BlockId;
}

export const blockKey = ({ x, y }: BlockId): string => `${x},${y}`;
export const blockOf = ({ col, row }: Field): BlockId => ({ x: Math.floor(col / BLOCK), y: Math.floor(row / BLOCK) });
/** Platz eines Felds in seinem Block. */
export const indexInBlock = ({ col, row }: Field): number =>
  (row - BLOCK * Math.floor(row / BLOCK)) * BLOCK + (col - BLOCK * Math.floor(col / BLOCK));
export const fieldInBlock = ({ x, y }: BlockId, index: number): Field => ({
  col: x * BLOCK + (index % BLOCK),
  row: y * BLOCK + Math.floor(index / BLOCK),
});

/** Fläche eines Blocks samt `ring` Nachbarblöcken in Weltkoordinaten. */
export function blockRect(lattice: Lattice, { x, y }: BlockId, ring = 0): Rect {
  const a = toWorld(lattice, { x: (x - ring) * BLOCK_WIDTH, y: (y - ring) * BLOCK_HEIGHT });
  // Ungerade Reihen stehen ein halbes Feld vor, die letzte reicht mit den Spitzen in die nächste.
  const b = toWorld(lattice, {
    x: (x + ring + 1) * BLOCK_WIDTH + HEX_MM / 2,
    y: (y + ring + 1) * BLOCK_HEIGHT + HEX_RADIUS / 2,
  });
  return { left: a.x, top: a.y, right: b.x, bottom: b.y };
}

/** Alle Blöcke, die eine Fläche in Weltkoordinaten berühren. */
export function blocksIn({ origin, worldPerMm }: Lattice, rect: Rect): BlockRange {
  const [width, height] = [BLOCK_WIDTH * worldPerMm, BLOCK_HEIGHT * worldPerMm];
  const [overX, overY] = [(HEX_MM / 2) * worldPerMm, (HEX_RADIUS / 2) * worldPerMm];
  return {
    from: { x: Math.floor((rect.left - overX - origin.x) / width), y: Math.floor((rect.top - overY - origin.y) / height) },
    to: { x: Math.floor((rect.right - origin.x) / width), y: Math.floor((rect.bottom - origin.y) / height) },
  };
}

export function* blocksOf({ from, to }: BlockRange): Generator<BlockId> {
  for (let y = from.y; y <= to.y; y++) for (let x = from.x; x <= to.x; x++) yield { x, y };
}

// ---------- Plan auf dem Gitter ----------

/** Feld des Gitters unter einem Planfeld. `corner` liegt unter dem ersten Planfeld, auch in ungeraden Reihen. */
export const fieldUnder = (corner: Field, col: number, row: number): Field => ({
  // Beginnt der Plan in einer vorstehenden Reihe, stehen seine eigenen ungeraden Reihen um ein Feld weiter.
  col: corner.col + col + (corner.row & row & 1),
  row: corner.row + row,
});

/** Mitte eines Plans mit dem ersten Feld bei `corner` in Weltkoordinaten. */
export function middleOf(lattice: Lattice, corner: Field, cols: number, rows: number): Point {
  const size = boardSize(cols, rows);
  const first = fieldCenter(corner.col, corner.row);
  return toWorld(lattice, {
    x: first.x - HEX_MM / 2 + size.width / 2,
    y: first.y - HEX_RADIUS + size.height / 2,
  });
}

/** Ausschnitt der Erde, den ein Plan mit dem ersten Feld bei `corner` zeigt; `lon` liegt immer in [-180, 180). */
export function frameAt(lattice: Lattice, corner: Field, cols: number, rows: number): Frame {
  const { lat, lon: endless } = worldToLonLat(middleOf(lattice, corner, cols, rows));
  const turned = endless - 360 * Math.floor((endless + 180) / 360);
  // Direkt an der Datumsgrenze kann die Rundung knapp hinausführen.
  const lon = turned < 180 ? Math.max(-180, turned) : -180;
  return { lat, lon, cols, rows, metersPerField: lattice.worldPerMm * HEX_MM * parallelLength(lat) };
}

/** Erstes Feld des Plans, dessen Mitte diesem Punkt in Weltkoordinaten am nächsten liegt: höchstens ein halbes Feld daneben. */
export function cornerFor(lattice: Lattice, middle: Point, cols: number, rows: number): Field {
  const size = boardSize(cols, rows);
  const { x, y } = toMm(lattice, middle);
  return fieldAt({ x: x - size.width / 2 + HEX_MM / 2, y: y - size.height / 2 + HEX_RADIUS });
}
