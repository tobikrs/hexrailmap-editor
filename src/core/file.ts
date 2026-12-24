import { withAbroadAsBorders, type Ground } from './abroad.ts';
import {
  edgeBetween,
  edgeVertices,
  fieldKey,
  inBoard,
  vertexNeighbors,
  type EdgeKey,
  type FieldKey,
} from './hex.ts';
import {
  canCarryRiver,
  MAX_COLS,
  MAX_ROWS,
  maxNumbers,
  MIN_SIZE,
  diceOf,
  numbersFor,
  TERRAINS,
  type Ferry,
  type GeoReference,
  type Harbour,
  type Place,
  type PlaceKind,
  type Plan,
  type PlanSettings,
  type Terrain,
} from './plan.ts';
import { describeNumbers, isDefaultDice, isDice, numberLabel, type Dice } from './dice.ts';
import { canCarryBorder, inRim } from './rim.ts';

export const FILE_FORMAT = 'dampfross-plan';
/**
 * 1: anderes Raster, wird abgelehnt. 2: Felder mit der Spitze nach oben, je Ort eine Nummer
 * (`number`). 3: je Ort eine Liste (`numbers`). 4: Grenzen als Kanten (`borders`); bis 3 war
 * Ausland ein Gelände. 5: other dice than two six sided ones (`dice`).
 */
export const FILE_VERSION = 5;
/** Plans with two six sided dice are still written as this, so that older versions open them. */
const PLAIN_VERSION = 4;
/** Ab hier gibt es `dice`. */
const DICE_VERSION = 5;
/** Ab hier gibt es `borders` statt Auslandsfeldern. */
const BORDERS_VERSION = 4;
const OLDEST_VERSION = 2;
export const FILE_EXTENSION = '.dampfross.json';

/** Meldung ist für den Nutzer bestimmt. */
export class PlanFileError extends Error {
  override name = 'PlanFileError';
}

const LETTERS: Record<Terrain, string> = { land: 'F', hill: 'H', sea: 'M', lake: 'S' };
const TERRAIN_OF = new Map<string, Ground>(TERRAINS.map((t) => [LETTERS[t], t]));
/** Ältere Formate kennen dazu `A` für Ausland. */
const GROUND_OF = new Map<string, Ground>([...TERRAIN_OF, ['A', 'abroad']]);

/** Lesbares JSON; Gelände als eine Buchstabenzeile je Feldreihe. */
export function serializePlan(plan: Plan): string {
  const terrain = Array.from({ length: plan.rows }, (_, row) =>
    plan.terrain
      .slice(row * plan.cols, (row + 1) * plan.cols)
      .map((t) => LETTERS[t])
      .join(''),
  );
  const head = {
    format: FILE_FORMAT,
    version: plan.dice && !isDefaultDice(plan.dice) ? FILE_VERSION : PLAIN_VERSION,
    title: plan.title,
    cols: plan.cols,
    rows: plan.rows,
    ...(plan.dice && !isDefaultDice(plan.dice) && { dice: plan.dice }),
    ...(plan.geo && { geo: plan.geo }),
    ...(plan.sources && { sources: plan.sources }),
    ...(plan.settings && { settings: plan.settings }),
  };
  const lists = {
    terrain,
    // Nur der von Hand oder vom Generator gesetzte Kartenrand; der übrige folgt den Nachbarfeldern.
    ...(plan.rim.size > 0 && { rim: [...plan.rim].map(([k, t]) => [k, LETTERS[t]]).sort() }),
    rivers: [...plan.rivers].sort(),
    borders: [...plan.borders].sort(),
    places: plan.places,
    harbours: plan.harbours,
    ferries: plan.ferries,
  };
  // Eine Zeile je Eintrag: gut lesbar und gut vergleichbar.
  const headLines = Object.entries(head).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
  const listLines = Object.entries(lists).map(([k, items]) =>
    items.length === 0
      ? `  "${k}": []`
      : `  "${k}": [\n${items.map((i) => `    ${JSON.stringify(i)}`).join(',\n')}\n  ]`,
  );
  return `{\n${[...headLines, ...listLines].join(',\n')}\n}\n`;
}

type Json = Record<string, unknown>;

function fail(message: string): never {
  throw new PlanFileError(message);
}
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Liest und prüft eine Plandatei. Wirft `PlanFileError` mit deutscher Meldung. */
export function parsePlan(text: string): Plan {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    fail('Die Datei ist kein gültiges JSON. Vielleicht ist sie beschädigt oder unvollständig.');
  }
  if (!isObject(data) || data['format'] !== FILE_FORMAT) {
    fail('Das ist keine Dampfross-Plandatei.');
  }
  const version = data['version'];
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    fail('In der Plandatei fehlt eine gültige Versionsnummer.');
  }
  if (version > FILE_VERSION) {
    fail(
      `Die Datei stammt aus einer neueren Programmversion (Format ${version}, bekannt ist ${FILE_VERSION}).`,
    );
  }

  if (version < OLDEST_VERSION) {
    fail(
      'Der Plan stammt aus einer älteren Programmversion mit anders ausgerichteten Feldern und lässt sich nicht mehr öffnen.',
    );
  }

  const cols = size(data['cols'], 'Spalten', MAX_COLS);
  const rows = size(data['rows'], 'Zeilen', MAX_ROWS);
  const letters = version < BORDERS_VERSION ? GROUND_OF : TERRAIN_OF;
  const ground = readTerrain(data['terrain'], cols, rows, letters);
  const rim = new Map(list(data, 'rim', 'Kartenrand').map((r) => readRim(r, cols, rows, letters)));
  const field = (value: unknown, what: string): FieldKey => {
    const match = typeof value === 'string' ? /^(\d+),(\d+)$/.exec(value) : null;
    if (!match) fail(`${what}: Die Feldangabe ${JSON.stringify(value)} ist ungültig.`);
    const [col, row] = [Number(match[1]), Number(match[2])];
    if (!inBoard(cols, rows, col, row)) fail(`${what}: Das Feld ${value} liegt außerhalb des Plans.`);
    return fieldKey(col, row);
  };

  const dice = version < DICE_VERSION ? {} : readDice(data['dice']);
  const places = readPlaces(list(data, 'places', 'Orte'), field, version, diceOf(dice));
  const base: Plan = {
    title: optionalText(data['title'], 'Der Titel'),
    cols,
    rows,
    // Ausland wird erst unten aufgelöst, in neuen Dateien gibt es keines.
    terrain: ground as Terrain[],
    rim: rim as Map<FieldKey, Terrain>,
    rivers: new Set(),
    borders: new Set(),
    places,
    harbours: list(data, 'harbours', 'Häfen').map((h, i): Harbour => {
      const what = `Hafen ${i + 1}`;
      if (!isObject(h)) fail(`${what} ist ungültig.`);
      const name = optionalText(h['name'], `${what}: Der Name`);
      return { field: field(h['field'], what), ...(name && { name }) };
    }),
    ferries: list(data, 'ferries', 'Fähren').map((f, i): Ferry => {
      const what = `Fähre ${i + 1}`;
      if (!isObject(f)) fail(`${what} ist ungültig.`);
      const from = field(f['from'], what);
      const to = field(f['to'], what);
      if (from === to) fail(`${what}: Anfang und Ende sind dasselbe Feld.`);
      return {
        id: `f${i + 1}`,
        from,
        to,
        path: list(f, 'path', what).map((p) => field(p, what)),
      };
    }),
    ...dice,
    ...readGeo(data['geo']),
    ...readSources(data['sources']),
    ...readSettings(data['settings'], diceOf(dice)),
  };
  const plan = version < BORDERS_VERSION ? withAbroadAsBorders(base, ground, rim) : base;
  const rivers = list(data, 'rivers', 'Flüsse').map((r) => readRiver(r, plan));
  const borders =
    version < BORDERS_VERSION ? plan.borders : new Set(list(data, 'borders', 'Grenzen').map((b) => readBorder(b, plan)));
  return { ...plan, rivers: new Set(rivers), borders };
}

function size(value: unknown, what: string, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < MIN_SIZE || value > max) {
    fail(`Die Anzahl der ${what} muss eine ganze Zahl von ${MIN_SIZE} bis ${max} sein.`);
  }
  return value;
}

function list(data: Json, key: string, what: string): unknown[] {
  const value = data[key] ?? [];
  if (!Array.isArray(value)) fail(`${what}: Der Eintrag „${key}“ muss eine Liste sein.`);
  return value;
}

function optionalText(value: unknown, what: string): string {
  if (value === undefined) return '';
  if (typeof value !== 'string') fail(`${what} muss ein Text sein.`);
  return value;
}

function readTerrain(value: unknown, cols: number, rows: number, letters: Map<string, Ground>): Ground[] {
  if (!Array.isArray(value) || value.length !== rows) {
    fail(`Das Gelände muss aus genau ${rows} Zeilen bestehen.`);
  }
  return value.flatMap((line: unknown, row) => {
    if (typeof line !== 'string' || line.length !== cols) {
      fail(`Geländezeile ${row + 1} muss genau ${cols} Buchstaben haben.`);
    }
    return [...line].map(
      (letter) =>
        letters.get(letter) ??
        fail(`Geländezeile ${row + 1} enthält das unbekannte Zeichen „${letter}“.`),
    );
  });
}

function readRim(
  value: unknown,
  cols: number,
  rows: number,
  letters: Map<string, Ground>,
): [FieldKey, Ground] {
  const [key, letter] = Array.isArray(value) ? (value as unknown[]) : [];
  const match = typeof key === 'string' ? /^(-?\d+),(-?\d+)$/.exec(key) : null;
  const terrain = typeof letter === 'string' ? letters.get(letter) : undefined;
  if (!match || !terrain || !inRim(cols, rows, Number(match[1]), Number(match[2]))) {
    fail(`Kartenrand: Der Eintrag ${JSON.stringify(value)} ist ungültig.`);
  }
  return [fieldKey(Number(match[1]), Number(match[2])), terrain];
}

function readPlaces(
  items: unknown[],
  field: (v: unknown, what: string) => FieldKey,
  version: number,
  dice: Dice,
): Place[] {
  const fields = new Set<FieldKey>();
  const owners = new Map<string, string>();
  return items.map((p, i): Place => {
    if (!isObject(p)) fail(`Ort ${i + 1} ist ungültig.`);
    const name = optionalText(p['name'], `Ort ${i + 1}: Der Name`);
    const what = `Ort ${i + 1}${name && ` („${name}“)`}`;
    const kind = p['kind'];
    if (kind !== 'town' && kind !== 'special' && kind !== 'dot') fail(`${what} hat eine unbekannte Art.`);
    const numbers = readNumbers(p, kind, what, version, dice);
    for (const number of numbers) {
      const label = numberLabel(dice, kind, number);
      const other = owners.get(label);
      if (other === what) fail(`${what} hat die Nummer ${label} doppelt.`);
      if (other) fail(`Die Nummer ${label} ist doppelt vergeben: ${other} und ${what}.`);
      owners.set(label, what);
    }
    const at = field(p['field'], what);
    if (fields.has(at)) fail(`Auf dem Feld ${at} liegen zwei Orte.`);
    fields.add(at);
    return { id: `o${i + 1}`, kind, name, numbers, field: at };
  });
}

function readNumbers(place: Json, kind: PlaceKind, what: string, version: number, dice: Dice): number[] {
  // Format 2 kannte nur eine Nummer je Ort, `null` hieß ohne Nummer.
  const single = place['number'] ?? null;
  const value = version === 2 ? (single === null ? [] : [single]) : place['numbers'];
  if (!Array.isArray(value)) fail(`${what}: Der Eintrag „numbers“ muss eine Liste sein.`);
  if (kind === 'dot' && value.length) fail(`${what} ist ein Stadtpunkt und darf keine Nummer haben.`);
  const numbers = value.map((number: unknown): number => {
    if (typeof number === 'number' && numbersFor({ dice }, kind).includes(number)) return number;
    return fail(
      `${what} hat die ungültige Nummer ${JSON.stringify(number)}. Erlaubt sind ${
        kind === 'special' ? '1 bis 6' : describeNumbers(dice)
      }.`,
    );
  });
  const most = maxNumbers(kind);
  if (numbers.length > most) {
    fail(`${what} hat ${numbers.length} Nummern, möglich ${most === 1 ? 'ist eine' : `sind ${most}`}.`);
  }
  return numbers.sort((a, b) => a - b);
}

/** Die Kante in Normalform, `null`, wenn die Angabe keine Feldkante ist. */
function readEdge(value: unknown): EdgeKey | null {
  if (typeof value !== 'string' || !/^-?\d+,-?\d+\|-?\d+,-?\d+$/.test(value)) return null;
  const [a, b] = edgeVertices(value);
  return vertexNeighbors(a).includes(b) ? edgeBetween(a, b) : null;
}

function readRiver(value: unknown, plan: Plan): EdgeKey {
  const edge = readEdge(value) ?? fail(`Die Flusskante ${JSON.stringify(value)} ist ungültig.`);
  if (canCarryRiver(plan, edge)) return edge;
  return fail(`Der Fluss auf der Kante ${value} liegt am Wasser oder am Rand des Plans.`);
}

function readBorder(value: unknown, plan: Plan): EdgeKey {
  const edge = readEdge(value) ?? fail(`Die Grenzkante ${JSON.stringify(value)} ist ungültig.`);
  if (canCarryBorder(plan, edge)) return edge;
  return fail(`Die Grenze auf der Kante ${value} liegt am Wasser oder außerhalb des Rahmens.`);
}

function readGeo(value: unknown): { geo?: GeoReference } {
  if (value === undefined) return {};
  if (isObject(value)) {
    const { lat, lon, metersPerField } = value;
    if (
      typeof lat === 'number' &&
      typeof lon === 'number' &&
      typeof metersPerField === 'number' &&
      Math.abs(lat) <= 90 &&
      Math.abs(lon) <= 180 &&
      metersPerField > 0
    ) {
      return { geo: { lat, lon, metersPerField } };
    }
  }
  return fail('Der Geo-Bezug der Datei ist ungültig.');
}

function readSources(value: unknown): { sources?: string[] } {
  if (value === undefined) return {};
  if (!Array.isArray(value) || !value.every((s) => typeof s === 'string')) {
    fail('Die Quellenangaben der Datei sind ungültig.');
  }
  return { sources: value };
}

/** Without the entry, and with two six sided dice, the plan carries none. */
function readDice(value: unknown): { dice?: Dice } {
  if (value === undefined) return {};
  if (!isDice(value)) {
    fail(
      'Die Würfel der Datei sind ungültig. Möglich sind zwei oder drei Würfel mit 4, 6, 8 oder 10 Seiten, kleinster zuerst; bei dreien steht für den ersten eine 2.',
    );
  }
  return isDefaultDice(value) ? {} : { dice: value };
}

/** Fehlt der Eintrag, war der Plan gezeichnet oder ist älter; er lässt sich trotzdem öffnen. */
function readSettings(value: unknown, dice: Dice): { settings?: PlanSettings } {
  if (value === undefined) return {};
  if (isObject(value)) {
    const { hillDensity, riverDensity, numbers, dots, home, neighbours } = value;
    const density = (d: unknown): d is number => typeof d === 'number' && d >= 0 && d <= 2;
    if (
      density(hillDensity) &&
      density(riverDensity) &&
      typeof numbers === 'number' &&
      Number.isInteger(numbers) &&
      numbers >= 0 &&
      numbers <= numbersFor({ dice }, 'town').length &&
      typeof dots === 'boolean' &&
      (home === null || (Array.isArray(home) && home.every((id) => typeof id === 'string'))) &&
      (neighbours === 'cities' || neighbours === 'countries')
    ) {
      return { settings: { hillDensity, riverDensity, numbers, dots, home, neighbours } };
    }
  }
  return fail('Die Einstellungen der Datei sind ungültig.');
}

/** Dateiname ohne Zeichen, die Windows ablehnt. */
export function fileName(plan: Plan, extension: string): string {
  const name = plan.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ');
  return `${name.trim().replace(/\.+$/, '') || 'Spielplan'}${extension}`;
}
