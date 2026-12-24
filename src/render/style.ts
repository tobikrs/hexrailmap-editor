import type { Terrain } from '../core/plan.ts';

/** Colours of the map, modelled on the original game plan. */
export interface MapStyle {
  land: string;
  hill: string;
  /** Short strokes on the inside of the edge of hills. */
  hachure: string;
  sea: string;
  lake: string;
  waves: string;
  /** Map rim outside the game: the same terrains, pale and greyed. */
  rim: Record<Terrain, string>;
  rimOutline: string;
  rimBorder: string;
  rimRiver: string;
  /** Line between playing fields and map rim. */
  limit: string;
  gridLand: string;
  gridHill: string;
  gridWater: string;
  /** Outline of hills and water. */
  outline: string;
  border: string;
  /** Rectangular frame around the plan. */
  frame: string;
  /** Small field coordinates on free land fields. */
  coordinates: string;
  river: string;
  ink: string;
  halo: string;
  town: string;
  /** Special destinations filled (white lettering) or only double outlined. */
  specialFilled: boolean;
  ferry: string;
}

export const COLOR_STYLE: MapStyle = {
  land: '#ffffff',
  hill: '#cf7a2e',
  hachure: '#2a1c10',
  sea: '#4ba3e0',
  lake: '#86c5ec',
  waves: '#123f6b',
  rim: { land: '#ececea', hill: '#ddbb9b', sea: '#a6cbe3', lake: '#c0dae9' },
  rimOutline: '#8f8f8c',
  rimBorder: '#e59a9c',
  rimRiver: '#93c8ea',
  limit: '#7b7b78',
  gridLand: '#a3a3a0',
  gridHill: '#96571f',
  gridWater: '#256ca6',
  outline: '#1a1a1a',
  border: '#d8232a',
  frame: '#1b6fb8',
  coordinates: '#92928e',
  river: '#1f9be8',
  ink: '#111111',
  halo: '#ffffff',
  town: '#d8232a',
  specialFilled: true,
  ferry: '#14274a',
};

/** Ink saving: areas stay white, outlines, hachures and waves carry the meaning. */
export const INK_SAVING_STYLE: MapStyle = {
  ...COLOR_STYLE,
  hill: '#fbeee0',
  sea: '#ffffff',
  lake: '#ffffff',
  waves: '#4ba3e0',
  rim: { land: '#f4f4f2', hill: '#f3e6d8', sea: '#dfecf4', lake: '#dfecf4' },
  gridLand: '#bdbdba',
  gridHill: '#d5b08c',
  gridWater: '#a9d2ef',
  specialFilled: false,
};
