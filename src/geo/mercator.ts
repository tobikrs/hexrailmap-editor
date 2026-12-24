/**
 * Web Mercator between world coordinates (0..1, origin top left as with map tiles) and plan millimetres. Both
 * systems are aligned alike; what remains is scale and offset.
 */
import { boardSize, HEX_MM, type Point } from '../core/hex.ts';
import type { GeoReference } from '../core/plan.ts';

export const EARTH_CIRCUMFERENCE = 40_075_016.686;
/** Limit of Web Mercator. */
export const MAX_LATITUDE = 85.05;

/** Excerpt of the Earth that the plan shows. */
export interface Frame extends GeoReference {
  cols: number;
  rows: number;
}

/** Axis-parallel rectangle. */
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

/** Circumference of the world at this latitude in metres. */
export const parallelLength = (lat: number): number =>
  EARTH_CIRCUMFERENCE * Math.cos((lat * Math.PI) / 180);

/** Latitude to which rules per scale refer. */
const REFERENCE_LATITUDE = 50;

/**
 * Field width in km, converted to 50° latitude. Rules per scale go by it and not by the real width: that
 * changes with the latitude, and the rule should not when panning.
 */
export const nominalKm = (worldPerMm: number): number =>
  (worldPerMm * HEX_MM * parallelLength(REFERENCE_LATITUDE)) / 1000;

export interface Projection {
  /** World coordinates of the top left plan corner. */
  origin: Point;
  /** World coordinates per millimetre. */
  worldPerMm: number;
}

/** Scale of a plan in world coordinates per millimetre. */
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

/** Plan area in world coordinates, extended all round by `margin` millimetres. */
export function frameRect(frame: Frame, margin = 0): Rect {
  const projection = projectionOf(frame);
  const { width, height } = boardSize(frame.cols, frame.rows);
  const a = toWorld(projection, { x: -margin, y: -margin });
  const b = toWorld(projection, { x: width + margin, y: height + margin });
  return { left: a.x, top: a.y, right: b.x, bottom: b.y };
}

/** Corners of the plan area in degrees. */
export function frameCorners(frame: Frame): { west: number; south: number; east: number; north: number } {
  const rect = frameRect(frame);
  const nw = worldToLonLat({ x: rect.left, y: rect.top });
  const se = worldToLonLat({ x: rect.right, y: rect.bottom });
  return { west: nw.lon, north: nw.lat, east: se.lon, south: se.lat };
}

/** Tiles of a zoom level that touch the rectangle. `x` can go beyond the date line. */
export function tilesIn(rect: Rect, z: number): { z: number; x: number; y: number }[] {
  const n = 2 ** z;
  const tiles = [];
  for (let y = Math.max(0, Math.floor(rect.top * n)); y <= Math.min(n - 1, Math.floor(rect.bottom * n)); y++) {
    for (let x = Math.floor(rect.left * n); x <= Math.floor(rect.right * n); x++) tiles.push({ z, x, y });
  }
  return tiles;
}
