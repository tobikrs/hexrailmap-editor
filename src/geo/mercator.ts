/**
 * Web-Mercator zwischen Weltkoordinaten (0..1, Nullpunkt oben links wie bei Kartenkacheln) und
 * Planmillimetern. Beide Systeme sind gleich ausgerichtet; es bleiben Maßstab und Verschiebung.
 */
import { boardSize, HEX_MM, type Point } from '../core/hex.ts';
import type { GeoReference } from '../core/plan.ts';

export const EARTH_CIRCUMFERENCE = 40_075_016.686;
/** Grenze von Web-Mercator. */
export const MAX_LATITUDE = 85.05;

/** Ausschnitt der Erde, den der Plan zeigt. */
export interface Frame extends GeoReference {
  cols: number;
  rows: number;
}

/** Achsenparalleles Rechteck. */
export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function lonLatToWorld(lon: number, lat: number): Point {
  const limited = Math.max(-MAX_LATITUDE, Math.min(MAX_LATITUDE, lat));
  const sin = Math.sin((limited * Math.PI) / 180);
  return { x: lon / 360 + 0.5, y: 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI) };
}

export function worldToLonLat(p: Point): { lon: number; lat: number } {
  return {
    lon: (p.x - 0.5) * 360,
    lat: (Math.atan(Math.sinh(Math.PI * (1 - 2 * p.y))) * 180) / Math.PI,
  };
}

/** Weltumfang auf Höhe dieses Breitengrads in Metern. */
export const parallelLength = (lat: number): number =>
  EARTH_CIRCUMFERENCE * Math.cos((lat * Math.PI) / 180);

/** Breitengrad, auf den sich Regeln je Maßstab beziehen. */
const REFERENCE_LATITUDE = 50;

/**
 * Feldbreite in km, umgerechnet auf 50° Breite. Regeln je Maßstab richten sich danach und nicht nach
 * der wirklichen Breite: Die ändert sich mit dem Breitengrad, die Regel soll es beim Verschieben nicht.
 */
export const nominalKm = (worldPerMm: number): number =>
  (worldPerMm * HEX_MM * parallelLength(REFERENCE_LATITUDE)) / 1000;

export interface Projection {
  /** Weltkoordinaten der linken oberen Planecke. */
  origin: Point;
  /** Weltkoordinaten je Millimeter. */
  worldPerMm: number;
}

/** Maßstab eines Plans in Weltkoordinaten je Millimeter. */
export const worldPerMmOf = ({ lat, metersPerField }: GeoReference): number =>
  metersPerField / HEX_MM / parallelLength(lat);

export function projectionOf(frame: Frame): Projection {
  const worldPerMm = worldPerMmOf(frame);
  const center = lonLatToWorld(frame.lon, frame.lat);
  const { width, height } = boardSize(frame.cols, frame.rows);
  return {
    origin: { x: center.x - (width / 2) * worldPerMm, y: center.y - (height / 2) * worldPerMm },
    worldPerMm,
  };
}

export const toMm = ({ origin, worldPerMm }: Projection, world: Point): Point => ({
  x: (world.x - origin.x) / worldPerMm,
  y: (world.y - origin.y) / worldPerMm,
});

export const toWorld = ({ origin, worldPerMm }: Projection, mm: Point): Point => ({
  x: origin.x + mm.x * worldPerMm,
  y: origin.y + mm.y * worldPerMm,
});

/** Planfläche in Weltkoordinaten, ringsum um `margin` Millimeter erweitert. */
export function frameRect(frame: Frame, margin = 0): Rect {
  const projection = projectionOf(frame);
  const { width, height } = boardSize(frame.cols, frame.rows);
  const a = toWorld(projection, { x: -margin, y: -margin });
  const b = toWorld(projection, { x: width + margin, y: height + margin });
  return { left: a.x, top: a.y, right: b.x, bottom: b.y };
}

/** Ecken der Planfläche in Grad. */
export function frameCorners(frame: Frame): { west: number; south: number; east: number; north: number } {
  const rect = frameRect(frame);
  const nw = worldToLonLat({ x: rect.left, y: rect.top });
  const se = worldToLonLat({ x: rect.right, y: rect.bottom });
  return { west: nw.lon, north: nw.lat, east: se.lon, south: se.lat };
}

/** Kacheln einer Zoomstufe, die das Rechteck berühren. `x` kann über die Datumsgrenze hinausgehen. */
export function tilesIn(rect: Rect, z: number): { z: number; x: number; y: number }[] {
  const n = 2 ** z;
  const tiles = [];
  for (let y = Math.max(0, Math.floor(rect.top * n)); y <= Math.min(n - 1, Math.floor(rect.bottom * n)); y++) {
    for (let x = Math.floor(rect.left * n); x <= Math.floor(rect.right * n); x++) tiles.push({ z, x, y });
  }
  return tiles;
}
