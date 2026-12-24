import type { FieldKey, Point } from '../../core/hex.ts';
import { DEFAULT_DICE, type Dice } from '../../core/dice.ts';
import type { PlanSettings } from '../../core/plan.ts';
import type { Rect } from '../mercator.ts';

/** Geodaten eines Ausschnitts. Alle Koordinaten in Planmillimetern, auch außerhalb des Plans. */
export interface GeoData {
  cols: number;
  rows: number;
  /** Breite eines Feldes in der Natur. */
  metersPerField: number;
  water: WaterShape[];
  waterways: Waterway[];
  /** Große Flüsse aus der mitgelieferten Liste; `null`, wo die Kartenkacheln genauer sind. */
  largeRivers: LargeRivers | null;
  settlements: Settlement[];
  /** Verlauf echter Fährlinien, an Kachelgrenzen geteilt. */
  ferries: Point[][];
  elevation: ElevationGrid | null;
  /** Flächen der Länder, vereinfacht und stellenweise ein bis zwei Kilometer ungenau. */
  countries: Country[];
  /** Genauer Verlauf der Staatsgrenzen, an Kachelgrenzen geteilt. */
  borders: Point[][];
}

/** Kleinste Flüsse der mitgelieferten Liste. */
export const LAST_RANK = 10;

export interface LargeRivers {
  /** Bis zu diesem Rang erscheinen Flüsse bei normaler Flussdichte. */
  rank: number;
  rivers: LargeRiver[];
}

export interface LargeRiver {
  /** 0 = größter Strom, `LAST_RANK` = kleiner Fluss. */
  rank: number;
  name: string;
  points: Point[];
}

export type WaterKind = 'ocean' | 'lake' | 'river';

export interface WaterShape {
  kind: WaterKind;
  rings: Point[][];
  /** Nur dieser Bereich (die Kachel) gilt; daneben wiederholt sich der Rand der Nachbarkachel. */
  clip: Rect;
}

export interface Waterway {
  name: string;
  kind: 'river' | 'canal' | 'stream';
  /** Führt nur zeitweise Wasser. */
  intermittent: boolean;
  points: Point[];
}

export type SettlementKind =
  | 'city'
  | 'town'
  | 'village'
  | 'hamlet'
  | 'suburb'
  | 'quarter'
  | 'neighbourhood'
  | 'island';

export interface Settlement {
  name: string;
  kind: SettlementKind;
  /** Rang aus den Kartendaten, 1 = sehr wichtig. */
  rank: number;
  /**
   * Ab welcher Detailstufe er erscheint: 0 = Hauptzoomstufe, -3 = drei Stufen gröber. Dazu kommt
   * 0..1 für die Reihenfolge in der Kachel, denn dort stehen größere Orte vorn.
   */
  detail: number;
  capital: boolean;
  at: Point;
}

/** Höhen in Metern auf einem regelmäßigen Gitter; `left`/`top` ist die Mitte des ersten Punkts. */
export interface ElevationGrid {
  left: number;
  top: number;
  step: number;
  width: number;
  height: number;
  data: Float32Array;
}

export interface Country {
  /** ISO-Ziffern oder der Name, wenn das Gebiet keinen Code hat. */
  id: string;
  name: string;
  /** Je Polygon: Außenring und Löcher. Leer, wenn das Land den Ausschnitt nicht berührt. */
  polygons: Point[][][];
  /** Felder des Plans und des Kartenrands, die zu ihm gehören, sofern sie Land sind; siehe `CountryMap`. */
  fields: FieldKey[];
}

export interface GenerateOptions {
  /** 0 = keine Hügel, 1 = üblich, 2 = viele. Wie viele es werden, hängt vom Gelände ab. */
  hillDensity: number;
  /** 0 = keine Flüsse, 1 = üblich, 2 = viele. */
  riverDensity: number;
  /** The dice of the plan. They belong to the plan, not to its settings. */
  dice: Dice;
  /** Gewünschte Zahl vergebener Nummern, höchstens so viele, wie die Würfel hergeben. Große Städte bekommen mehrere davon. */
  numbers: number;
  ferries: boolean;
  specials: boolean;
  /** Weitere Städte als Punkte ohne Nummer, nur zur Orientierung. */
  dots: boolean;
  /** Heimatländer (`Country.id`). `null`: kein Ausland. */
  home: readonly string[] | null;
  /** Wie Sonderziele an der Grenze heißen: nach einer wichtigen Stadt des Nachbarlands oder dem Land. */
  neighbours: 'cities' | 'countries';
}

/** Was davon schon Hügel und Flüsse der Vorschau bestimmt. */
export type Density = Pick<GenerateOptions, 'hillDensity' | 'riverDensity'>;

export const DEFAULT_OPTIONS: GenerateOptions = {
  hillDensity: 1,
  riverDensity: 1,
  dice: DEFAULT_DICE,
  numbers: 36,
  ferries: true,
  specials: true,
  dots: true,
  home: null,
  neighbours: 'cities',
};

/** Was davon in der Plandatei steht. */
export const planSettings = ({ hillDensity, riverDensity, numbers, dots, home, neighbours }: GenerateOptions): PlanSettings => ({
  hillDensity,
  riverDensity,
  numbers,
  dots,
  home,
  neighbours,
});
