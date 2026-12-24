// Five regions against which the generator is measured, and the excerpts for the preview.
import type { Field } from '../src/core/hex.ts';
import { cornerFor, frameAt, latticeAt, latticeOfPlan, stepFor, type Lattice } from '../src/geo/live/grid.ts';
import { lonLatToWorld, type Frame } from '../src/geo/mercator.ts';

export interface Region extends Frame {
  id: string;
  title: string;
}

export const REGIONS: Region[] = [
  { id: 'hamburg', title: 'Hamburg', lat: 53.55, lon: 10.0, metersPerField: 1300, cols: 32, rows: 24 },
  { id: 'nordsee', title: 'Nordseeküste', lat: 53.72, lon: 8.0, metersPerField: 6000, cols: 32, rows: 24 },
  { id: 'saechsische-schweiz', title: 'Sächsische Schweiz', lat: 50.93, lon: 14.15, metersPerField: 1300, cols: 32, rows: 24 },
  { id: 'schweiz', title: 'Schweiz', lat: 46.8, lon: 8.25, metersPerField: 11500, cols: 32, rows: 24 },
  { id: 'israel', title: 'Israel', lat: 31.5, lon: 35.0, metersPerField: 21000, cols: 32, rows: 24 },
];

/** Excerpt of the preview: a plan with the first field at `corner`. */
export interface PreviewRegion {
  id: string;
  lattice: Lattice;
  corner: Field;
  cols: number;
  rows: number;
  frame: Frame;
  /** Home countries the tests compute with; their tiles are stored along. */
  homes: readonly string[];
}

/** On the grid of the zoom level closest to `km`. */
export function previewAt(id: string, lat: number, lon: number, km: number, cols = 32, rows = 24, homes: readonly string[] = []): PreviewRegion {
  const lattice = latticeAt(stepFor(km));
  const corner = cornerFor(lattice, lonLatToWorld(lon, lat), cols, rows);
  return { id, lattice, corner, cols, rows, frame: frameAt(lattice, corner, cols, rows), homes };
}

/** Congruent with a reference region, so they share the stored tiles. */
function previewOf(id: string, homes: readonly string[] = []): PreviewRegion {
  const { cols, rows, ...region } = REGIONS.find((r) => r.id === id)!;
  const lattice = latticeOfPlan({ ...region, cols, rows });
  return { id, lattice, corner: { col: 0, row: 0 }, cols, rows, frame: frameAt(lattice, { col: 0, row: 0 }, cols, rows), homes };
}

/**
 * City, coast below 9 km per field, mountains above that and in portrait the furthest zoom level. With
 * borders: a whole country and a coast full of small islands where two countries meet.
 */
export const PREVIEWS: PreviewRegion[] = [
  previewOf('hamburg'),
  previewOf('nordsee', ['Deutschland', 'Niederlande']),
  previewOf('schweiz', ['Schweiz', 'Italien']),
  previewAt('europa', 50, 20, 200, 22, 34, ['Frankreich']),
  previewAt('deutschland', 51.2, 10.3, 38, 32, 24, ['Deutschland']),
  previewAt('schaeren', 59, 11.15, 3, 13, 10, ['Norwegen', 'Schweden']),
];
