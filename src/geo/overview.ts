/**
 * The small overview map of the map mode: country outlines in Web Mercator and the window around
 * the frame. Drawn from the arcs of the atlas, so every line appears once and nothing is closed.
 */
import type { Topology } from 'topojson-specification';
import { frameRect, lonLatToWorld, parallelLength, type Frame } from './mercator.ts';

/** The world is this many units wide in the path, so that the numbers stay readable. */
export const WORLD = 10_000;
/** The window is at least this wide in meters, and at least this many frames. */
const LEAST_METERS = 2_500_000;
const LEAST_FRAMES = 3;

/** One SVG path with all outlines. The date line cuts lines apart and is never drawn itself. */
export function outlinePath(atlas: Topology): string {
  const { scale, translate } = atlas.transform!;
  let path = '';
  for (const arc of atlas.arcs) {
    let [x, y] = [0, 0];
    let last: number | null = null;
    let pen = false;
    for (const step of arc) {
      x += step[0]!;
      y += step[1]!;
      const lon = x * scale[0]! + translate[0]!;
      const lat = y * scale[1]! + translate[1]!;
      // Jumping across the date line, or running along it, is no coast and no border.
      const cut = last !== null && (Math.abs(lon - last) > 180 || (Math.abs(lon) > 179.9 && Math.abs(last) > 179.9));
      const at = lonLatToWorld(lon, Math.max(-85, Math.min(85, lat)));
      path += `${pen && !cut ? 'L' : 'M'}${(at.x * WORLD).toFixed(1)} ${(at.y * WORLD).toFixed(1)}`;
      pen = true;
      last = lon;
    }
  }
  return path;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The part of the world the overview shows, centred on the frame, and the frame within it, both in
 * path units. `size` is the drawing area in screen pixels.
 */
export function overviewOf(frame: Frame, size: { width: number; height: number }): { view: Box; mark: Box } {
  const rect = frameRect(frame);
  const [x, y] = [(rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2];
  const width = Math.max(LEAST_METERS / parallelLength(frame.lat), LEAST_FRAMES * (rect.right - rect.left)) * WORLD;
  const pixel = width / size.width;
  const height = pixel * size.height;
  // A tiny frame still shows as a small box.
  const [w, h] = [Math.max((rect.right - rect.left) * WORLD, 4 * pixel), Math.max((rect.bottom - rect.top) * WORLD, 3 * pixel)];
  return {
    view: { x: x * WORLD - width / 2, y: y * WORLD - height / 2, width, height },
    mark: { x: x * WORLD - w / 2, y: y * WORLD - h / 2, width: w, height: h },
  };
}
