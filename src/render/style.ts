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
    gridLand: '#bdbdba',
  gridHill: '#d5b08c',
  gridWater: '#a9d2ef',
  specialFilled: false,
};
