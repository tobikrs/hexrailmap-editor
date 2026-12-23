/**
 * Gelände, Flüsse und Grenzen einer Zoomstufe, gerechnet in Blöcken. Ein Block hängt nur von
 * Zoomstufe und Ort ab, nie vom Ausschnitt oder von der Reihenfolge: Beim Verschieben bleibt jedes
 * Feld, wie es ist. Fehlt für einen Block noch eine Kachel, auch weit nebenan, gibt es ihn noch nicht.
 */
import {
  edgeBetween,
  edgeFields,
  edgeVertices,
  fieldCenter,
  fieldEdge,
  HEX_MM,
  neighbors,
  vertexFields,
  vertexNeighbors,
  type EdgeKey,
  type Field,
  type VertexKey,
} from '../../core/hex.ts';
import { isWater, type Terrain } from '../../core/plan.ts';
import { HillMap, type FieldRelief } from '../generate/hills.ts';
import { LAKE, LAND, OCEAN, RIVER } from '../generate/raster.ts';
import { shiftedRank, wayToWater } from '../generate/rivers.ts';
import { DEFAULT_OPTIONS, LAST_RANK, type Density } from '../generate/types.ts';
import { MAX_LAGOON, MIN_RIVER_WATER } from '../generate/water.ts';
import { rankFor, type ListedRiver } from '../large-rivers.ts';
import { elevationZoom, tileZoom } from '../load.ts';
import { nominalKm, parallelLength, tilesIn } from '../mercator.ts';
import type { TileId } from '../tiles.ts';
import { COAST_FROM, CoastMap } from './coast.ts';
import type { CountryMap } from './countries.ts';
import {
  BLOCK,
  BLOCK_FIELDS,
  blockKey,
  blockOf,
  blockRect,
  blocksOf,
  fieldInBlock,
  indexInBlock,
  metersAt,
  type BlockId,
  type BlockRange,
  type Lattice,
} from './grid.ts';
import type { Lands } from './lands.ts';
import { ListRivers } from './list-rivers.ts';
import { snapRivers, type MapTile, type PlacedTile } from './map-tile.ts';
import { blockRelief, waterShares } from './measure.ts';
import { leastLength, RiverChoice } from './river-choice.ts';
import { riverNet, type Course } from './river-net.ts';

/**
 * Umkreis in Blöcken, dessen Höhen für die Hügel eines Blocks gleich mitgeladen werden. Gemessen
 * reichen 12 Felder, das sind 16. Fragt die Regel im Einzelfall weiter, lädt sie dort nach.
 */
export const HILL_RING = 2;
/** Rand in Blöcken für das Flussnetz nah dran. Unter 100 % zählt die Länge der Flüsse, das lädt bei Bedarf nach. */
const RIVER_RING = 1;
/** Kürzere Flüsse stehen nah dran nicht für sich, in Feldern. Doppelte Dichte viertelt das. */
const MIN_RIVER = 9;
/** Bis zu so vielen Feldern gilt ein See als eine Stelle: Ein Fluss vom See zum selben See verbindet nichts. */
const MAX_LAKE = 40;
const longEnough = (density: number): number => MIN_RIVER / density ** 2;
/** Ab dieser Feldbreite in km liegt die Flussliste nah genug an den Kacheln, um Läufe zuzuordnen. */
const LIST_FROM = 3;

/** Woher die Kacheln kommen. `undefined` heißt: noch nicht da, ist jetzt angefordert. */
export interface LiveTiles {
  map(id: TileId): MapTile | undefined;
  /** Höhen in Metern, 256 × 256; `null`, wo es keine gibt. */
  heights(id: TileId): Float32Array | null | undefined;
}

/** Mitgelieferte Daten, die eine Zoomstufe braucht; siehe `needs`. */
export interface Sources {
  lands: Lands | null;
  rivers: readonly ListedRiver[] | null;
}

/** Die Heimat, Kennungen wie `Country.id`; alles andere Land ist Ausland. */
export interface Homeland {
  home: readonly string[];
  /** Länder auf demselben Gitter. */
  countries: CountryMap;
}

/** Fertiger Block. Kanten in den Schlüsseln des Gitters. */
export interface Block extends BlockId {
  /** Je Feld, zeilenweise. Im Ausland stehen keine Hügel. */
  terrain: Terrain[];
  /** Hügel ohne Rücksicht auf Wasser und Ausland: Beides beachtet der fertige Plan selbst. */
  hills: boolean[];
  /** Landfelder im Ausland; `null` ohne Heimatland. */
  abroad: boolean[] | null;
  /** Sichtbare Flusskanten: beide Seiten sind Land. */
  rivers: EdgeKey[];
  /** Flusskanten auch durch Wasser, für den fertigen Plan. */
  course: EdgeKey[];
  /** Grenze zwischen Heimat und Ausland, nie am Wasser; leer ohne Heimatland. */
  borders: EdgeKey[];
  /** Landmassen je Feld, zuerst die, für die es steht; nur, wo Land vor Meer geht. */
  masses: number[][] | null;
}

interface Water {
  /** LAND, OCEAN, LAKE oder RIVER. */
  kind: Uint8Array;
  /** Wasseranteil laut Kacheln. */
  share: Float64Array;
}

/** Fluss einer Kachel auf den Feldkanten, dazu je Kante die Blöcke ihrer beiden Felder: x, y, x, y. */
interface SnappedRiver {
  name: string;
  edges: readonly EdgeKey[];
  blocks: Int32Array;
}

/** Bricht eine Rechnung ab, bis die fehlende Kachel da ist. */
const MISSING = new Error('Kachel fehlt noch');

/** Welche mitgelieferten Daten diese Zoomstufe braucht. */
export function needs({ worldPerMm }: Lattice): { lands: boolean; rivers: boolean } {
  const km = nominalKm(worldPerMm);
  return { lands: km >= COAST_FROM, rivers: km >= LIST_FROM };
}

export class LiveMap {
  readonly lattice: Lattice;
  readonly mapZoom: number;
  readonly heightZoom: number;
  readonly #tiles: LiveTiles;
  /** Land geht vor Meer; `null`, wo die Kacheln entscheiden. */
  readonly #coast: CoastMap | null;
  /** Große Flüsse weit draußen; `null`, wo die Kacheln gelten. */
  #listed: ListRivers | null = null;
  readonly #rank: number | null;
  readonly #rivers: Sources['rivers'];
  /** Nah dran sagt die Liste nur, welche Läufe der Kacheln zu großen Flüssen gehören. */
  readonly #large: ListRivers | null;
  #density: Density = { hillDensity: DEFAULT_OPTIONS.hillDensity, riverDensity: DEFAULT_OPTIONS.riverDensity };
  #hills: HillMap;
  /** Welche Flüsse bei weniger als 100 % bleiben. */
  #choice: RiverChoice | null = null;
  readonly #relief = new Map<string, FieldRelief[]>();
  readonly #water = new Map<string, Water>();
  readonly #snapped = new Map<string, readonly SnappedRiver[]>();
  readonly #ground = new Map<string, number>();
  /** Flussnetze bei 100 %, je Block und samt seinen Nachbarn; sie gelten bei jeder Dichte. */
  readonly #nets = new Map<string, ReadonlySet<EdgeKey>>();
  readonly #wideNets = new Map<string, ReadonlySet<EdgeKey>>();
  readonly #names = new Map<string, ReadonlyMap<EdgeKey, readonly string[]>>();
  readonly #lakes = new Map<string, string | null>();
  readonly #courses = new Map<string, ReadonlySet<EdgeKey>>();
  readonly #ways = new Map<VertexKey, EdgeKey[]>();
  readonly #blocks = new Map<string, Block>();

  constructor(lattice: Lattice, tiles: LiveTiles, { lands, rivers }: Sources) {
    const km = nominalKm(lattice.worldPerMm);
    const wanted = needs(lattice);
    if ((wanted.lands && !lands) || (wanted.rivers && !rivers)) throw new Error('Länder oder Flussliste fehlen');
    this.lattice = lattice;
    this.#tiles = tiles;
    // Der Breitengrad kürzt sich heraus: Eine Stufe hat überall dieselben Kacheln.
    const frame = { lat: 0, lon: 0, cols: 1, rows: 1, metersPerField: lattice.worldPerMm * HEX_MM * parallelLength(0) };
    // Für die Vorschau reicht die nächstgröbere Stufe. Unter Stufe 9 fehlen aber fast alle Flüsse.
    this.mapZoom = Math.max(3, tileZoom(frame) - (tileZoom(frame) === 9 ? 0 : 1));
    this.heightZoom = Math.max(1, elevationZoom(frame) - 1);
    this.#coast = wanted.lands ? new CoastMap(lattice, lands!, km) : null;
    this.#rank = rankFor(km);
    this.#rivers = rivers;
    this.#large = this.#rank === null && wanted.rivers ? new ListRivers(lattice, rivers!, LAST_RANK) : null;
    this.#hills = this.#hillMap();
    this.#chooseRivers();
  }

  /**
   * Andere Mengen an Hügeln und Flüssen; `true`, wenn sich etwas ändert. Gemerkt bleiben Höhen, Wasser
   * und das Flussnetz bei 100 %, verworfen wird nur, was von der Menge abhängt.
   */
  setDensity({ hillDensity, riverDensity }: Density): boolean {
    const old = this.#density;
    const [hills, rivers] = [hillDensity !== old.hillDensity, riverDensity !== old.riverDensity];
    if (!hills && !rivers) return false;
    this.#density = { hillDensity, riverDensity };
    this.#blocks.clear();
    if (hills) this.#hills = this.#hillMap();
    if (rivers) {
      this.#courses.clear();
      this.#ways.clear();
      this.#chooseRivers();
    }
    return true;
  }

  #hillMap(): HillMap {
    return new HillMap(
      (col, row) => this.#reliefOf(blockOf({ col, row }))[indexInBlock({ col, row })]!,
      (row) => metersAt(this.lattice, row),
      this.#density.hillDensity,
    );
  }

  #chooseRivers(): void {
    const { riverDensity } = this.#density;
    this.#listed = this.#rank === null ? null : new ListRivers(this.lattice, this.#rivers!, shiftedRank(this.#rank, riverDensity));
    if (this.#listed || riverDensity === 0 || riverDensity >= 1) return void (this.#choice = null);
    const namesOf = (edge: EdgeKey) => {
      // Am Blockrand kennt manchmal nur einer der beiden Blöcke die Kante.
      const [a, b] = edgeFields(edge).map((f) => this.#namesIn(blockOf(f)).get(edge));
      return a && b ? [...new Set([...a, ...b])] : (a ?? b ?? null);
    };
    const lakeAt = (vertex: VertexKey) => {
      const shore = vertexFields(vertex).find((f) => this.#groundAt(f) === LAKE);
      return shore ? (this.#lakeOf(shore) ?? vertex) : null;
    };
    this.#choice = new RiverChoice(leastLength(riverDensity), namesOf, lakeAt);
  }

  /** Fordert an, was der Block voraussichtlich braucht, damit alles nebeneinander lädt. */
  request(id: BlockId): void {
    const { hillDensity, riverDensity } = this.#density;
    const ring = this.#listed || riverDensity === 0 ? 0 : RIVER_RING;
    for (const tile of this.#mapTiles(id, ring)) this.#tiles.map(tile);
    if (hillDensity === 0) return;
    for (const tile of tilesIn(blockRect(this.lattice, id, HILL_RING), this.heightZoom)) this.#tiles.heights(tile);
  }

  /**
   * Der fertige Block oder `null`, solange noch Kacheln fehlen; die sind dann angefordert. Gemerkt
   * wird er ohne Heimatland, ein anderes kostet deshalb kaum Zeit.
   */
  block(id: BlockId, homeland: Homeland | null = null): Block | null {
    try {
      const block = remember(this.#blocks, blockKey(id), () => this.#compute(id));
      return homeland ? this.#atHome(block, homeland) : block;
    } catch (error) {
      if (error === MISSING) return null;
      throw error;
    }
  }

  #compute(id: BlockId): Block {
    const fields = Array.from({ length: BLOCK_FIELDS }, (_, i) => fieldInBlock(id, i));
    const hills = fields.map(({ col, row }) => this.#density.hillDensity > 0 && this.#hills.isHill(col, row));
    const terrain = fields.map((field, i): Terrain => {
      const ground = this.#groundAt(field);
      return ground === OCEAN ? 'sea' : ground === LAKE ? 'lake' : hills[i] ? 'hill' : 'land';
    });
    // Sortiert, denn gelegt werden Flüsse in der Reihenfolge, in der Blöcke gefragt sind.
    const course = [...this.#course(id)].filter((edge) => !this.#isStub(edge)).sort();
    return {
      ...id,
      terrain,
      hills,
      abroad: null,
      course,
      rivers: course.filter(this.#isDry),
      borders: [],
      masses: this.#coast && fields.map((field) => this.#massesAt(field)),
    };
  }

  /** Derselbe Block mit Ausland: dort ohne Hügel, dazu die Grenze wie in `withAbroadAsBorders`. */
  #atHome(block: Block, { home, countries }: Homeland): Block {
    const isAbroad = (field: Field) => !home.includes(countries.at(field));
    const abroad = block.terrain.map((t, i) => !isWater(t) && isAbroad(fieldInBlock(block, i)));
    const borders = new Set<EdgeKey>();
    block.terrain.forEach((terrain, i) => {
      if (isWater(terrain)) return;
      const { col, row } = fieldInBlock(block, i);
      neighbors(col, row).forEach((n, d) => {
        // Sind beide sicher auf derselben Seite, kommt es auf das Wasser nicht an, und keine Kachel fehlt.
        const known = countries.measured(n);
        if (known !== null && !home.includes(known) === abroad[i]) return;
        if (this.#groundAt(n) === LAND && isAbroad(n) !== abroad[i]) borders.add(fieldEdge(col, row, d));
      });
    });
    return {
      ...block,
      terrain: block.terrain.map((t, i) => (abroad[i] ? 'land' : t)),
      abroad,
      borders: [...borders].sort(),
    };
  }

  // ---------- Kacheln ----------

  #mapTiles = (id: BlockId, ring: number): TileId[] => tilesIn(blockRect(this.lattice, id, ring), this.mapZoom);

  #placed(id: BlockId, ring: number): PlacedTile[] {
    const ids = this.#mapTiles(id, ring);
    // Erst alle anfragen, dann abbrechen: So laden sie nebeneinander.
    const found = ids.map((tile) => this.#tiles.map(tile));
    return found.map((tile, i) => ({ id: ids[i]!, tile: tile ?? missing() }));
  }

  #snap(placed: PlacedTile): readonly SnappedRiver[] {
    const { z, x, y } = placed.id;
    return remember(this.#snapped, `${z}/${x}/${y}`, () =>
      [...snapRivers(placed, this.lattice)].map(([name, edges]) => ({
        name,
        edges,
        blocks: Int32Array.from(edges.flatMap((edge) => edgeFields(edge).map(blockOf).flatMap((b) => [b.x, b.y]))),
      })),
    );
  }

  #reliefOf(id: BlockId): FieldRelief[] {
    return remember(this.#relief, blockKey(id), () => {
      const ids = tilesIn(blockRect(this.lattice, id), this.heightZoom);
      const found = ids.map((tile) => this.#tiles.heights(tile));
      const tiles = new Map(found.map((tile, i) => [`${ids[i]!.x},${ids[i]!.y}`, tile === undefined ? missing() : tile]));
      return blockRelief(this.lattice, id, this.heightZoom, (x, y) => tiles.get(`${x},${y}`) ?? null);
    });
  }

  // ---------- Wasser ----------

  #waterOf(id: BlockId): Water {
    return remember(this.#water, blockKey(id), () => {
      const shares = waterShares(this.lattice, id, this.#placed(id, 0));
      const kind = new Uint8Array(BLOCK_FIELDS);
      for (let i = 0; i < BLOCK_FIELDS; i++) {
        const [ocean, lake, river] = [shares[OCEAN][i]!, shares[LAKE][i]!, shares[RIVER][i]!];
        const field = fieldInBlock(id, i);
        const y = this.lattice.origin.y + fieldCenter(field.col, field.row).y * this.lattice.worldPerMm;
        // Jenseits der Kartengrenze bei 85° gibt es keine Daten, dort steht Meer.
        if (y < 0 || y > 1) kind[i] = OCEAN;
        else if (this.#coast) {
          // Seen und breite Flüsse kommen weiter aus den Kacheln, dürfen aber keine Landbrücke öffnen.
          if (!this.#coast.isLand(field.col, field.row)) kind[i] = OCEAN;
          else if (lake + river >= 0.5 && !this.#coast.measure(field.col, field.row).bridge) kind[i] = lake >= river ? LAKE : RIVER;
        } else if (ocean + lake + river >= 0.5) {
          kind[i] = ocean >= lake && ocean >= river ? OCEAN : lake >= river ? LAKE : RIVER;
        }
      }
      return { kind, share: shares[LAND].map((land) => 1 - land) };
    });
  }
  #kindAt = (field: Field): number => this.#waterOf(blockOf(field)).kind[indexInBlock(field)]!;
  #shareAt = (field: Field): number => this.#waterOf(blockOf(field)).share[indexInBlock(field)]!;

  /** LAND, OCEAN oder LAKE, wie es im Plan steht. */
  #groundAt = (field: Field): number =>
    remember(this.#ground, `${field.col},${field.row}`, () => {
      const kind = this.#withoutRiver(field);
      if (kind !== LAKE) return kind;
      // Kleine Lagunen direkt am Meer sähen als einzelnes Seefeld wie ein Fehler aus.
      const isLake = (f: Field) => this.#withoutRiver(f) === LAKE;
      const lagoon = spread(field, isLake, MAX_LAGOON, MAX_LAGOON);
      if (lagoon.length > MAX_LAGOON) return LAKE;
      return lagoon.flatMap(({ col, row }) => neighbors(col, row)).some((f) => this.#withoutRiver(f) === OCEAN) ? OCEAN : LAKE;
    });

  /** Kennung eines überschaubaren Sees, für alle seine Felder gleich; `null` bei großen und bei breiten Flüssen. */
  #lakeOf(field: Field): string | null {
    const key = ({ col, row }: Field) => `See ${col},${row}`;
    return remember(this.#lakes, key(field), () => {
      const lake = spread(field, (f) => this.#groundAt(f) === LAKE, MAX_LAKE, MAX_LAKE);
      const id = lake.length > MAX_LAKE ? null : lake.map(key).sort()[0]!;
      if (id) for (const f of lake) this.#lakes.set(key(f), id);
      return id;
    });
  }

  /** Breite Flüsse sind Binnenwasser, kurze Aufweitungen ohne anderes Wasser daneben bleiben Land. */
  #withoutRiver(field: Field): number {
    const kind = this.#kindAt(field);
    if (kind !== RIVER) return kind;
    const river = spread(field, (f) => this.#kindAt(f) === RIVER, MIN_RIVER_WATER, MIN_RIVER_WATER - 1);
    if (river.length >= MIN_RIVER_WATER) return LAKE;
    const beside = river.flatMap(({ col, row }) => neighbors(col, row)).map(this.#kindAt);
    return beside.includes(OCEAN) || beside.includes(LAKE) ? LAKE : LAND;
  }

  #massesAt({ col, row }: Field): number[] {
    const coast = this.#coast!;
    if (!coast.isLand(col, row)) return [];
    const own = coast.pieceOf(col, row)?.mass ?? -1;
    const others = coast.measure(col, row).pieces.filter((p) => p.share > 0.05).map((p) => p.mass);
    return [...new Set([own, ...others])];
  }

  // ---------- Flüsse ----------

  #isDry = (edge: EdgeKey): boolean => edgeFields(edge).every((f) => this.#groundAt(f) === LAND);

  /** Flusskanten an diesem Block, auch durch Wasser. */
  #course(id: BlockId): ReadonlySet<EdgeKey> {
    return remember(this.#courses, blockKey(id), () => {
      const { riverDensity } = this.#density;
      if (riverDensity === 0) return new Set();
      if (!this.#listed) {
        if (riverDensity > 1) return this.#layNet(id, riverDensity);
        return new Set([...this.#net(id)].filter((edge) => this.#choice?.keeps(edge) ?? true));
      }
      const course = new Set(this.#listed.edges(id));
      for (const near of blocksOf(around(id, 1))) {
        for (const mouth of this.#listed.mouths(near)) {
          for (const edge of this.#wayFrom(mouth)) if (edgeFields(edge).some((f) => isIn(id, f))) course.add(edge);
        }
      }
      return course;
    });
  }

  /** In breiten Mündungstrichtern hört die Liste auf; der Fluss geht dann bis ans Wasser weiter. */
  #wayFrom(mouth: VertexKey): EdgeKey[] {
    return remember(this.#ways, mouth, () => {
      const isShore = (v: VertexKey) => vertexFields(v).some((f) => this.#groundAt(f) !== LAND);
      if (isShore(mouth)) return [];
      const taken = (edge: EdgeKey) => edgeFields(edge).some((f) => this.#listed!.edges(blockOf(f)).has(edge));
      const next = (v: VertexKey) => vertexNeighbors(v).filter((n) => {
        const edge = edgeBetween(v, n);
        return this.#isDry(edge) && !taken(edge);
      });
      return wayToWater(mouth, isShore, next, this.#shareAt);
    });
  }

  /** Einzelne Kanten zwischen zwei Gewässern sähen wie ein Versehen aus. */
  #isStub(edge: EdgeKey): boolean {
    if (!this.#listed || !this.#isDry(edge)) return false;
    return !edgeVertices(edge).some((v) =>
      vertexNeighbors(v).some((n) => {
        const other = edgeBetween(v, n);
        if (other === edge) return false;
        return this.#course(blockOf(edgeFields(other)[0])).has(other) && this.#isDry(other);
      }),
    );
  }

  /** Flussnetz bei 100 %. */
  #net(id: BlockId): ReadonlySet<EdgeKey> {
    return remember(this.#nets, blockKey(id), () => this.#layNet(id, 1));
  }

  /** Kanten dieses Netzes mit den Namen aus den Kacheln, '' für ergänzte Stücke. */
  #namesIn(id: BlockId): ReadonlyMap<EdgeKey, readonly string[]> {
    return remember(this.#names, blockKey(id), () => {
      const names = new Map([...this.#net(id)].map((edge) => [edge, new Set<string>()]));
      for (const tile of this.#placed(id, RIVER_RING)) {
        for (const { name, edges } of names.size ? this.#snap(tile) : []) for (const edge of edges) names.get(edge)?.add(name);
      }
      return new Map([...names].map(([edge, found]) => [edge, found.size ? [...found] : ['']]));
    });
  }

  /** Flussnetz nah dran bei mindestens 100 %, gerechnet mit den acht Nachbarblöcken. */
  #layNet(id: BlockId, density: number): ReadonlySet<EdgeKey> {
    const ring = around(id, RIVER_RING);
    const tiles = this.#placed(id, RIVER_RING);
    const [left, top, size] = [ring.from.x * BLOCK, ring.from.y * BLOCK, (2 * RIVER_RING + 1) * BLOCK];
    const isInside = ({ col, row }: Field) => col >= left && row >= top && col < left + size && row < top + size;
    // Das Netz fragt dieselben Felder vielfach.
    const wet: (boolean | undefined)[] = [];
    const byName = new Map<string, Set<EdgeKey>>();
    for (const tile of tiles) {
      for (const { name, edges, blocks } of this.#snap(tile)) {
        const isNear = (i: number) => blocks[i]! >= ring.from.x && blocks[i]! <= ring.to.x && blocks[i + 1]! >= ring.from.y && blocks[i + 1]! <= ring.to.y;
        const near = edges.filter((_, i) => isNear(4 * i) || isNear(4 * i + 2));
        if (near.length === 0) continue;
        const all = byName.get(name) ?? new Set();
        byName.set(name, all);
        for (const edge of near) all.add(edge);
      }
    }
    const large = new Set<VertexKey>();
    if (this.#large) for (const near of blocksOf(ring)) for (const edge of this.#large.edges(near)) for (const v of edgeVertices(edge)) large.add(v);
    const measured = [...byName]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, set]) => {
        const edges = [...set];
        // Gemessen nur in den Kacheln um diesen Block, sonst hinge die Auswahl vom bisherigen Weg ab.
        const length = tiles.reduce((sum, { tile }) => sum + (tile.lengths.get(name) ?? 0), 0);
        const beside = edges.filter((edge) => edgeVertices(edge).some((v) => large.has(v))).length;
        return { name, edges, length, large: 2 * beside >= edges.length };
      });
    const isWet = (f: Field) => isInside(f) && (wet[(f.row - top) * size + f.col - left] ??= this.#kindAt(f) !== LAND);
    const share = (f: Field) => (isInside(f) ? this.#shareAt(f) : 0);
    const isMain = ({ length, large }: (typeof measured)[number], density: number) =>
      large || length >= longEnough(density) * HEX_MM * this.lattice.worldPerMm;
    let net = remember(this.#wideNets, blockKey(id), () =>
      riverNet(measured.map((c): Course => ({ ...c, main: isMain(c, 1) })), isWet, isInside, share),
    );
    // Bei mehr als 100 % stehen kürzere Flüsse für sich. Die übrigen verbinden nur noch, ihre Lücken sind schon zu.
    const others = measured.filter((c) => !isMain(c, 1)).map((c): Course => (isMain(c, density) ? { ...c, main: true } : { ...c, name: '', main: false }));
    if (others.some(({ main }) => main)) net = riverNet(others, isWet, isInside, share, net);
    return new Set([...net].filter((edge) => edgeFields(edge).some((f) => isIn(id, f))));
  }
}

const missing = (): never => {
  throw MISSING;
};

/** Wert aus der Ablage; erst wenn er vollständig berechnet ist, wird er gemerkt. */
function remember<K, V>(map: Map<K, V>, key: K, make: () => V): V {
  let value = map.get(key);
  if (value === undefined) map.set(key, (value = make()));
  return value;
}

const isIn = ({ x, y }: BlockId, field: Field): boolean => {
  const own = blockOf(field);
  return own.x === x && own.y === y;
};
const around = ({ x, y }: BlockId, ring: number): BlockRange => ({
  from: { x: x - ring, y: y - ring },
  to: { x: x + ring, y: y + ring },
});

/** Zusammenhängende Felder ab `start`, höchstens `steps` Schritte weit; bricht über `most` Feldern ab. */
function spread(start: Field, include: (field: Field) => boolean, steps: number, most = Infinity): Field[] {
  const found = [start];
  const seen = new Set([`${start.col},${start.row}`]);
  let from = 0;
  for (let step = 0; step < steps; step++) {
    const to = found.length;
    for (; from < to; from++) {
      for (const n of neighbors(found[from]!.col, found[from]!.row)) {
        const key = `${n.col},${n.row}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (include(n)) found.push(n);
        if (found.length > most) return found;
      }
    }
  }
  return found;
}
