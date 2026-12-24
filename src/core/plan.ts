import {
  boardSize,
  edgeFields,
  inBoard,
  parseField,
  type EdgeKey,
  type Field,
  type FieldKey,
} from './hex.ts';
import { DEFAULT_DICE, townNumbers, type Dice } from './dice.ts';
import { MAX_TOWN_NUMBERS, SPECIAL_NUMBERS } from './rules.ts';

export const TERRAINS = ['land', 'hill', 'sea', 'lake'] as const;
export type Terrain = (typeof TERRAINS)[number];

export const TERRAIN_NAMES: Record<Terrain, string> = {
  land: 'Flachland',
  hill: 'Hügel',
  sea: 'Meer',
  lake: 'See',
};

/** `dot`: town dot, a town only for orientation. It does not take part in the game and never has a number. */
export type PlaceKind = 'town' | 'special' | 'dot';

export const PLACE_NAMES: Record<PlaceKind, string> = {
  town: 'Ort',
  special: 'Sonderziel',
  dot: 'Stadtpunkt',
};

export interface Place {
  id: string;
  kind: PlaceKind;
  name: string;
  /**
   * Ascending, each number only once per kind in the plan. Place: up to three of the dice numbers, special
   * destination: at most one of 1–6 (S1–S6), town dot: none. Empty if no number was free any more.
   */
  numbers: readonly number[];
  field: FieldKey;
}

/** Ferry landing on a field without a place. */
export interface Harbour {
  field: FieldKey;
  name?: string;
}

export interface Ferry {
  id: string;
  from: FieldKey;
  to: FieldKey;
  /** Water fields from start to end. Empty means: no water connection, ferry faulty. */
  path: FieldKey[];
}

export interface GeoReference {
  /** Centre of the plan in degrees. */
  lat: number;
  lon: number;
  /** Edge-to-edge measure of a field in the real world. */
  metersPerField: number;
}

/**
 * The settings with which the plan was generated from real landscape, so that it can later be adjusted with
 * the same ones. Corresponds to the part of `GenerateOptions` that the user interface offers.
 */
export interface PlanSettings {
  /** 0 = no hills, 1 = usual, 2 = many. */
  hillDensity: number;
  /** 0 = no rivers, 1 = usual, 2 = many. */
  riverDensity: number;
  /** Wanted count of assigned numbers. */
  numbers: number;
  /** Further towns as red dots. */
  dots: boolean;
  /** Home countries (`Country.id`), `null`: nothing abroad. */
  home: readonly string[] | null;
  /** How special destinations at the border are named. */
  neighbours: 'cities' | 'countries';
}

/** A game plan. Is never changed; commands deliver a new plan. */
export interface Plan {
  readonly title: string;
  readonly cols: number;
  readonly rows: number;
  /** Row by row, index = `row * cols + col`. */
  readonly terrain: readonly Terrain[];
  /** Terrain on the map rim set by hand or by the generator, see `rim.ts`. */
  readonly rim: ReadonlyMap<FieldKey, Terrain>;
  readonly rivers: ReadonlySet<EdgeKey>;
  /** Borders on field edges, on the map rim too. The network does not lead across them, see `ferries.ts`. */
  readonly borders: ReadonlySet<EdgeKey>;
  readonly places: readonly Place[];
  readonly harbours: readonly Harbour[];
  readonly ferries: readonly Ferry[];
  /** Only set when the plan is not played with two six sided dice, see `diceOf`. */
  readonly dice?: Dice;
  readonly geo?: GeoReference;
  /** Only for plans from real landscape, older ones have none. */
  readonly settings?: PlanSettings;
  /** Source credits for map and printout, e.g. “© OpenStreetMap-Mitwirkende”. */
  readonly sources?: readonly string[];
}

export const MIN_SIZE = 3;
export const MAX_COLS = 120;
export const MAX_ROWS = 80;

export function createPlan(
  cols: number,
  rows: number,
  options: { title?: string; terrain?: Terrain } = {},
): Plan {
  return {
    title: options.title ?? '',
    cols,
    rows,
    terrain: new Array<Terrain>(cols * rows).fill(options.terrain ?? 'land'),
    rim: new Map(),
    rivers: new Set(),
    borders: new Set(),
    places: [],
    harbours: [],
    ferries: [],
  };
}

export const isWater = (terrain: Terrain | undefined): boolean =>
  terrain === 'sea' || terrain === 'lake';

/** Terrain of a field, `undefined` outside the plan. */
export function terrainAt(plan: Plan, col: number, row: number): Terrain | undefined {
  return inBoard(plan.cols, plan.rows, col, row) ? plan.terrain[row * plan.cols + col] : undefined;
}

export function terrainOf(plan: Plan, field: FieldKey): Terrain | undefined {
  const { col, row } = parseField(field);
  return terrainAt(plan, col, row);
}

export const planSize = (plan: Plan) => boardSize(plan.cols, plan.rows);

export function allFields(plan: Plan): Field[] {
  return plan.terrain.map((_, i) => ({ col: i % plan.cols, row: Math.floor(i / plan.cols) }));
}

/** Places, town dots, harbours and ferry landings lie on flat land or hills. */
export const canBuildOn = (terrain: Terrain | undefined): boolean =>
  terrain === 'land' || terrain === 'hill';

/** Places and special destinations, without town dots. */
export const inGame = (place: Pick<Place, 'kind'>): boolean => place.kind !== 'dot';

/** Rivers lie between two fields of the plan that are both not water. */
export function canCarryRiver(plan: Plan, edge: EdgeKey): boolean {
  return edgeFields(edge).every((f) => {
    const terrain = terrainAt(plan, f.col, f.row);
    return terrain !== undefined && !isWater(terrain);
  });
}

export const placeAt = (plan: Plan, field: FieldKey): Place | undefined =>
  plan.places.find((p) => p.field === field);

/** The dice this plan is played with. */
export const diceOf = (plan: Pick<Plan, 'dice'>): Dice => plan.dice ?? DEFAULT_DICE;

/** All numbers that exist in this plan for this kind. */
export const numbersFor = (plan: Pick<Plan, 'dice'>, kind: PlaceKind): readonly number[] =>
  kind === 'special' ? SPECIAL_NUMBERS : kind === 'town' ? townNumbers(diceOf(plan)) : [];

/** The most numbers a place of this kind may have. */
export const maxNumbers = (kind: PlaceKind): number =>
  kind === 'special' ? 1 : kind === 'town' ? MAX_TOWN_NUMBERS : 0;

/** Assigned numbers of a kind with their place, ascending. */
export const numberOwners = (plan: Plan, kind: PlaceKind): Map<number, Place> =>
  new Map(
    plan.places
      .filter((p) => p.kind === kind)
      .flatMap((p) => p.numbers.map((n) => [n, p] as const))
      .sort(([a], [b]) => a - b),
  );

/** Coordinate as on the original: letter of the row and number of the column, e.g. “C5”. */
export function fieldName(field: FieldKey): string {
  const { col, row } = parseField(field);
  const letter = (n: number) => String.fromCharCode(65 + n);
  return `${row < 26 ? '' : letter(Math.floor(row / 26) - 1)}${letter(row % 26)}${col + 1}`;
}

export const describeField = (field: FieldKey): string => `Feld ${fieldName(field)}`;
