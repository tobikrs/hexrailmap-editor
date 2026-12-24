import type { FieldKey, Point } from '../../core/hex.ts';
import { DEFAULT_DICE, type Dice } from '../../core/dice.ts';
import type { PlanSettings } from '../../core/plan.ts';
import type { Rect } from '../mercator.ts';

/** Geodata of an excerpt. All coordinates in plan millimetres, outside the plan as well. */
export interface GeoData {
  cols: number;
  rows: number;
  /** Width of a field in the real world. */
  metersPerField: number;
  water: WaterShape[];
  waterways: Waterway[];
  /** Large rivers from the bundled list; `null` where the map tiles are more accurate. */
  largeRivers: LargeRivers | null;
  settlements: Settlement[];
  /** Course of real ferry lines, split at tile borders. */
  ferries: Point[][];
  elevation: ElevationGrid | null;
  /** Areas of the countries, simplified and in places off by one to two kilometres. */
  countries: Country[];
  /** Exact course of the national borders, split at tile borders. */
  borders: Point[][];
}

/** Smallest rivers of the bundled list. */
export const LAST_RANK = 10;

export interface LargeRivers {
  /** Up to this rank rivers appear at normal river density. */
  rank: number;
  rivers: LargeRiver[];
}

export interface LargeRiver {
  /** 0 = largest stream, `LAST_RANK` = small river. */
  rank: number;
  name: string;
  points: Point[];
}

export type WaterKind = 'ocean' | 'lake' | 'river';

export interface WaterShape {
  kind: WaterKind;
  rings: Point[][];
  /** Only this area (the tile) applies; beside it the margin of the neighbouring tile repeats. */
  clip: Rect;
}

export interface Waterway {
  name: string;
  kind: 'river' | 'canal' | 'stream';
  /** Carries water only at times. */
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
  /** Rank from the map data, 1 = very important. */
  rank: number;
  /**
   * From which detail level it appears: 0 = main zoom level, -3 = three levels coarser. Added to that is 0..1
   * for the order within the tile, because larger places come first there.
   */
  detail: number;
  capital: boolean;
  at: Point;
}

/** Heights in metres on a regular grid; `left`/`top` is the centre of the first point. */
export interface ElevationGrid {
  left: number;
  top: number;
  step: number;
  width: number;
  height: number;
  data: Float32Array;
}

export interface Country {
  /** ISO digits, or the name if the territory has no code. */
  id: string;
  name: string;
  /** Per polygon: outer ring and holes. Empty if the country does not touch the excerpt. */
  polygons: Point[][][];
  /** Fields of the plan and the map rim that belong to it, provided they are land; see `CountryMap`. */
  fields: FieldKey[];
}

export interface GenerateOptions {
  /** 0 = no hills, 1 = usual, 2 = many. How many there will be depends on the terrain. */
  hillDensity: number;
  /** 0 = no rivers, 1 = usual, 2 = many. */
  riverDensity: number;
  /** The dice of the plan. They belong to the plan, not to its settings. */
  dice: Dice;
  /** Wanted count of assigned numbers, at most as many as the dice give. Large cities get several of them. */
  numbers: number;
  ferries: boolean;
  specials: boolean;
  /** Further towns as dots without a number, only for orientation. */
  dots: boolean;
  /** Home countries (`Country.id`). `null`: nothing abroad. */
  home: readonly string[] | null;
  /**
   * How special destinations at the border are named: after an important town of the neighbouring country, or
   * the country.
   */
  neighbours: 'cities' | 'countries';
}

/** Which of this already determines hills and rivers of the preview. */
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

/** Which of this is in the plan file. */
export const planSettings = ({ hillDensity, riverDensity, numbers, dots, home, neighbours }: GenerateOptions): PlanSettings => ({
  hillDensity,
  riverDensity,
  numbers,
  dots,
  home,
  neighbours,
});
