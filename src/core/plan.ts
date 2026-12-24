import {
  boardSize,
  edgeFields,
  inBoard,
  parseField,
  type EdgeKey,
  type Field,
  type FieldKey,
} from './hex.ts';
import { MAX_TOWN_NUMBERS, SPECIAL_NUMBERS, TOWN_NUMBERS } from './rules.ts';

export const TERRAINS = ['land', 'hill', 'sea', 'lake'] as const;
export type Terrain = (typeof TERRAINS)[number];

export const TERRAIN_NAMES: Record<Terrain, string> = {
  land: 'Flachland',
  hill: 'Hügel',
  sea: 'Meer',
  lake: 'See',
};

/** `dot`: Stadtpunkt, eine Stadt nur zur Orientierung. Er spielt nicht mit und hat nie eine Nummer. */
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
   * Aufsteigend, jede Nummer im Plan nur einmal je Art. Ort: bis zu drei aus 11–66, Sonderziel:
   * höchstens eine aus 1–6 (S1–S6), Stadtpunkt: keine. Leer, wenn keine Nummer mehr frei war.
   */
  numbers: readonly number[];
  field: FieldKey;
}

/** Fähranleger auf einem Feld ohne Ort. */
export interface Harbour {
  field: FieldKey;
  name?: string;
}

export interface Ferry {
  id: string;
  from: FieldKey;
  to: FieldKey;
  /** Wasserfelder vom Anfang zum Ende. Leer heißt: keine Wasserverbindung, Fähre fehlerhaft. */
  path: FieldKey[];
}

export interface GeoReference {
  /** Mittelpunkt des Plans in Grad. */
  lat: number;
  lon: number;
  /** Kante-zu-Kante-Maß eines Feldes in der Natur. */
  metersPerField: number;
}

/**
 * Die Einstellungen, mit denen der Plan aus echter Landschaft entstand, damit man ihn später mit
 * denselben anpassen kann. Entspricht dem Teil von `GenerateOptions`, den die Oberfläche anbietet.
 */
export interface PlanSettings {
  /** 0 = keine Hügel, 1 = üblich, 2 = viele. */
  hillDensity: number;
  /** 0 = keine Flüsse, 1 = üblich, 2 = viele. */
  riverDensity: number;
  /** Gewünschte Zahl vergebener Nummern. */
  numbers: number;
  /** Weitere Städte als rote Punkte. */
  dots: boolean;
  /** Heimatländer (`Country.id`), `null`: kein Ausland. */
  home: readonly string[] | null;
  /** Wie Sonderziele an der Grenze heißen. */
  neighbours: 'cities' | 'countries';
}

/** Ein Spielplan. Wird nie verändert; Befehle liefern einen neuen Plan. */
export interface Plan {
  readonly title: string;
  readonly cols: number;
  readonly rows: number;
  /** Zeilenweise, Index = `row * cols + col`. */
  readonly terrain: readonly Terrain[];
  /** Von Hand oder vom Generator gesetztes Gelände am Kartenrand, siehe `rim.ts`. */
  readonly rim: ReadonlyMap<FieldKey, Terrain>;
  readonly rivers: ReadonlySet<EdgeKey>;
  /** Grenzen auf Feldkanten, auch am Kartenrand. Das Netz führt nicht über sie, siehe `ferries.ts`. */
  readonly borders: ReadonlySet<EdgeKey>;
  readonly places: readonly Place[];
  readonly harbours: readonly Harbour[];
  readonly ferries: readonly Ferry[];
  readonly geo?: GeoReference;
  /** Nur bei Plänen aus echter Landschaft, ältere haben keine. */
  readonly settings?: PlanSettings;
  /** Quellenangaben für Karte und Ausdruck, z. B. „© OpenStreetMap-Mitwirkende“. */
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

/** Gelände eines Feldes, `undefined` außerhalb des Plans. */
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

/** Orte, Stadtpunkte, Häfen und Fähranleger liegen auf Flachland oder Hügeln. */
export const canBuildOn = (terrain: Terrain | undefined): boolean =>
  terrain === 'land' || terrain === 'hill';

/** Orte und Sonderziele, ohne Stadtpunkte. */
export const inGame = (place: Pick<Place, 'kind'>): boolean => place.kind !== 'dot';

/** Flüsse liegen zwischen zwei Feldern des Plans, die beide kein Wasser sind. */
export function canCarryRiver(plan: Plan, edge: EdgeKey): boolean {
  return edgeFields(edge).every((f) => {
    const terrain = terrainAt(plan, f.col, f.row);
    return terrain !== undefined && !isWater(terrain);
  });
}

export const placeAt = (plan: Plan, field: FieldKey): Place | undefined =>
  plan.places.find((p) => p.field === field);

/** Eine Nummer, wie sie auf dem Plan steht: 11 oder S1. */
export const numberLabel = (kind: PlaceKind, number: number): string =>
  kind === 'special' ? `S${number}` : `${number}`;

/** Alle Nummern eines Ortes, z. B. „25/26“. Leer, wenn er keine hat. */
export const placeLabel = (place: Pick<Place, 'kind' | 'numbers'>): string =>
  place.numbers.map((n) => numberLabel(place.kind, n)).join('/');

/** Alle Nummern, die es für diese Art gibt. */
export const numbersFor = (kind: PlaceKind): readonly number[] =>
  kind === 'special' ? SPECIAL_NUMBERS : kind === 'town' ? TOWN_NUMBERS : [];

/** So viele Nummern darf ein Ort dieser Art höchstens haben. */
export const maxNumbers = (kind: PlaceKind): number =>
  kind === 'special' ? 1 : kind === 'town' ? MAX_TOWN_NUMBERS : 0;

/** Vergebene Nummern einer Art mit ihrem Ort, aufsteigend. */
export const numberOwners = (plan: Plan, kind: PlaceKind): Map<number, Place> =>
  new Map(
    plan.places
      .filter((p) => p.kind === kind)
      .flatMap((p) => p.numbers.map((n) => [n, p] as const))
      .sort(([a], [b]) => a - b),
  );

/** Koordinate wie auf dem Original: Buchstabe der Zeile und Nummer der Spalte, z. B. „C5“. */
export function fieldName(field: FieldKey): string {
  const { col, row } = parseField(field);
  const letter = (n: number) => String.fromCharCode(65 + n);
  return `${row < 26 ? '' : letter(Math.floor(row / 26) - 1)}${letter(row % 26)}${col + 1}`;
}

export const describeField = (field: FieldKey): string => `Feld ${fieldName(field)}`;
