import type { Terrain } from '../core/plan.ts';

/** Farben der Karte, angelehnt an den Original-Spielplan. */
export interface MapStyle {
  land: string;
  hill: string;
  /** Kurze Striche innen am Rand der Hügel. */
  hachure: string;
  sea: string;
  lake: string;
  waves: string;
  abroad: string;
  /** Kartenrand außerhalb des Spiels: dieselben Gelände, blass und angegraut. */
  rim: Record<Terrain, string>;
  rimOutline: string;
  rimBorder: string;
  rimRiver: string;
  /** Linie zwischen Spielfeldern und Kartenrand. */
  limit: string;
  gridLand: string;
  gridHill: string;
  gridWater: string;
  /** Umriss von Hügeln und Wasser. */
  outline: string;
  border: string;
  /** Rechteckiger Rahmen um den Plan. */
  frame: string;
  /** Kleine Feldkoordinaten auf freien Landfeldern. */
  coordinates: string;
  river: string;
  ink: string;
  halo: string;
  town: string;
  /** Sonderziele gefüllt (weiße Schrift) oder nur doppelt umrandet. */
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
  abroad: '#ffffff',
  rim: { land: '#ececea', abroad: '#ececea', hill: '#ddbb9b', sea: '#a6cbe3', lake: '#c0dae9' },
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

/** Tintensparend: Flächen bleiben weiß, Umrisse, Schraffen und Wellen tragen die Aussage. */
export const INK_SAVING_STYLE: MapStyle = {
  ...COLOR_STYLE,
  hill: '#fbeee0',
  sea: '#ffffff',
  lake: '#ffffff',
  waves: '#4ba3e0',
  rim: { land: '#f4f4f2', abroad: '#f4f4f2', hill: '#f3e6d8', sea: '#dfecf4', lake: '#dfecf4' },
  gridLand: '#bdbdba',
  gridHill: '#d5b08c',
  gridWater: '#a9d2ef',
  specialFilled: false,
};
