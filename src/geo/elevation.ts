/** Höhenkacheln (Terrarium) zu einem Gitter in Planmillimetern zusammensetzen. Ohne Netz und Browser. */
import type { ElevationGrid } from './generate/types.ts';
import { toMm, type Projection } from './mercator.ts';
import type { TileId } from './tiles.ts';

export const ELEVATION_TILE = 256;

export interface ElevationTile extends TileId {
  /** Bildpunkte als RGBA, 256 × 256. */
  pixels: Uint8Array | Uint8ClampedArray;
}

/** Fehlende Kacheln bleiben `NaN`. */
export function elevationGrid(
  tiles: readonly ElevationTile[],
  projection: Projection,
): ElevationGrid | null {
  if (tiles.length === 0) return null;
  const minX = Math.min(...tiles.map((t) => t.x));
  const minY = Math.min(...tiles.map((t) => t.y));
  const width = (Math.max(...tiles.map((t) => t.x)) - minX + 1) * ELEVATION_TILE;
  const height = (Math.max(...tiles.map((t) => t.y)) - minY + 1) * ELEVATION_TILE;
  const data = new Float32Array(width * height).fill(NaN);
  for (const tile of tiles) {
    const left = (tile.x - minX) * ELEVATION_TILE;
    const top = (tile.y - minY) * ELEVATION_TILE;
    for (let y = 0; y < ELEVATION_TILE; y++) {
      for (let x = 0; x < ELEVATION_TILE; x++) {
        const i = 4 * (y * ELEVATION_TILE + x);
        const { pixels } = tile;
        data[(top + y) * width + left + x] =
          pixels[i]! * 256 + pixels[i + 1]! + pixels[i + 2]! / 256 - 32768;
      }
    }
  }
  const n = 2 ** tiles[0]!.z * ELEVATION_TILE;
  const first = toMm(projection, {
    x: (minX * ELEVATION_TILE + 0.5) / n,
    y: (minY * ELEVATION_TILE + 0.5) / n,
  });
  return { left: first.x, top: first.y, step: 1 / n / projection.worldPerMm, width, height, data };
}
