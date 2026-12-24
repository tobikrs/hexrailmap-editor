/**
 * Terrain, rivers and borders of one zoom level, computed in blocks. A block depends only on zoom level and
 * location, never on the excerpt or the order: when panning, every field stays as it is. If a tile is still
 * missing for a block, even far to the side, the block does not exist yet.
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
 * Radius in blocks whose heights are loaded along for the hills of a block. As measured, 12 fields are
 * enough, that is 16. If the rule asks further in individual cases, it loads them then.
 */
export const HILL_RING = 2;
/**
 * Margin in blocks for the river network close up. Below 100 % the length of the rivers counts, which loads
 * on demand.
 */
const RIVER_RING = 1;
/** Shorter rivers do not stand on their own close up, in fields. Double density quarters this. */
const MIN_RIVER = 9;
/**
 * A lake of up to this many fields counts as one spot: a river from the lake to the same lake connects
 * nothing.
 */
const MAX_LAKE = 40;
const longEnough = (density: number): number => MIN_RIVER / density ** 2;
/** From this field width in km the river list is close enough to the tiles to match courses. */
const LIST_FROM = 3;

/** Where the tiles come from. `undefined` means: not there yet, has now been requested. */
export interface LiveTiles {
  map(id: TileId): MapTile | undefined;
  /** Heights in metres, 256 × 256; `null` where there are none. */
  heights(id: TileId): Float32Array | null | undefined;
}

/** Bundled data that a zoom level needs; see `needs`. */
export interface Sources {
  lands: Lands | null;
  rivers: readonly ListedRiver[] | null;
}

/** The home, identifiers like `Country.id`; all other land is abroad. */
export interface Homeland {
  home: readonly string[];
  /** Countries on the same grid. */
  countries: CountryMap;
}

/** Finished block. Edges in the keys of the grid. */
export interface Block extends BlockId {
  /** Per field, row by row. There are no hills abroad. */
  terrain: Terrain[];
  /** Hills without regard to water and abroad: the finished plan takes care of both itself. */
  hills: boolean[];
  /** Land fields abroad; `null` without a home country. */
  abroad: boolean[] | null;
  /** Visible river edges: both sides are land. */
  rivers: EdgeKey[];
  /** River edges also through water, for the finished plan. */
  course: EdgeKey[];
  /** Border between home and abroad, never on water; empty without a home country. */
  borders: EdgeKey[];
  /** Landmasses per field, first the one it stands for; only where land takes precedence over sea. */
  masses: number[][] | null;
}

interface Water {
  /** LAND, OCEAN, LAKE or RIVER. */
  kind: Uint8Array;
  /** Water share according to the tiles. */
  share: Float64Array;
}

/** River of a tile on the field edges, plus for each edge the blocks of its two fields: x, y, x, y. */
interface SnappedRiver {
  name: string;
  edges: readonly EdgeKey[];
  blocks: Int32Array;
}

/** Aborts a computation until the missing tile is there. */
const MISSING = new Error('Kachel fehlt noch');

/** Which bundled data this zoom level needs. */
export function needs({ worldPerMm }: Lattice): { lands: boolean; rivers: boolean } {
  const km = nominalKm(worldPerMm);
  return { lands: km >= COAST_FROM, rivers: km >= LIST_FROM };
}

export class LiveMap {
  readonly lattice: Lattice;
  readonly mapZoom: number;
  readonly heightZoom: number;
  readonly #tiles: LiveTiles;
  /** Land takes precedence over sea; `null` where the tiles decide. */
  readonly #coast: CoastMap | null;
  /** Large rivers far out; `null` where the tiles apply. */
  #listed: ListRivers | null = null;
  readonly #rank: number | null;
  readonly #rivers: Sources['rivers'];
  /** Close up, the list only says which courses of the tiles belong to large rivers. */
  readonly #large: ListRivers | null;
  #density: Density = { hillDensity: DEFAULT_OPTIONS.hillDensity, riverDensity: DEFAULT_OPTIONS.riverDensity };
  #hills: HillMap;
  /** Which rivers stay at less than 100 %. */
  #choice: RiverChoice | null = null;
  readonly #relief = new Map<string, FieldRelief[]>();
  readonly #water = new Map<string, Water>();
  readonly #snapped = new Map<string, readonly SnappedRiver[]>();
  readonly #ground = new Map<string, number>();
  /** River networks at 100 %, per block and including its neighbours; they apply at any density. */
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
    // The latitude cancels out: a level has the same tiles everywhere.
    const frame = { lat: 0, lon: 0, cols: 1, rows: 1, metersPerField: lattice.worldPerMm * HEX_MM * parallelLength(0) };
    // For the preview the next coarser level is enough. But below level 9 almost all rivers are missing.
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
   * Other amounts of hills and rivers; `true` if something changes. Heights, water and the river network at
   * 100 % stay remembered, only what depends on the amount is discarded.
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
      // At the block edge sometimes only one of the two blocks knows the edge.
      const [a, b] = edgeFields(edge).map((f) => this.#namesIn(blockOf(f)).get(edge));
      return a && b ? [...new Set([...a, ...b])] : (a ?? b ?? null);
    };
    const lakeAt = (vertex: VertexKey) => {
      const shore = vertexFields(vertex).find((f) => this.#groundAt(f) === LAKE);
      return shore ? (this.#lakeOf(shore) ?? vertex) : null;
    };
    this.#choice = new RiverChoice(leastLength(riverDensity), namesOf, lakeAt);
  }

  /** Requests what the block will probably need, so that everything loads in parallel. */
  request(id: BlockId): void {
    const { hillDensity, riverDensity } = this.#density;
    const ring = this.#listed || riverDensity === 0 ? 0 : RIVER_RING;
    for (const tile of this.#mapTiles(id, ring)) this.#tiles.map(tile);
    if (hillDensity === 0) return;
    for (const tile of tilesIn(blockRect(this.lattice, id, HILL_RING), this.heightZoom)) this.#tiles.heights(tile);
  }

  /**
   * The finished block, or `null` while tiles are still missing; those have then been requested. It is
   * remembered without a home country, so another one costs hardly any time.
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
    // Sorted, because rivers are laid in the order in which blocks are asked for.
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

  /** The same block with abroad: without hills there, plus the border as in `withAbroadAsBorders`. */
  #atHome(block: Block, { home, countries }: Homeland): Block {
    const isAbroad = (field: Field) => !home.includes(countries.at(field));
    const abroad = block.terrain.map((t, i) => !isWater(t) && isAbroad(fieldInBlock(block, i)));
    const borders = new Set<EdgeKey>();
    block.terrain.forEach((terrain, i) => {
      if (isWater(terrain)) return;
      const { col, row } = fieldInBlock(block, i);
      neighbors(col, row).forEach((n, d) => {
        // If both are certainly on the same side, the water does not matter, and no tile is missing.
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

  // ---------- Tiles ----------

  #mapTiles = (id: BlockId, ring: number): TileId[] => tilesIn(blockRect(this.lattice, id, ring), this.mapZoom);

  #placed(id: BlockId, ring: number): PlacedTile[] {
    const ids = this.#mapTiles(id, ring);
    // Request all first, then abort: that way they load in parallel.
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

  // ---------- Water ----------

  #waterOf(id: BlockId): Water {
    return remember(this.#water, blockKey(id), () => {
      const shares = waterShares(this.lattice, id, this.#placed(id, 0));
      const kind = new Uint8Array(BLOCK_FIELDS);
      for (let i = 0; i < BLOCK_FIELDS; i++) {
        const [ocean, lake, river] = [shares[OCEAN][i]!, shares[LAKE][i]!, shares[RIVER][i]!];
        const field = fieldInBlock(id, i);
        const y = this.lattice.origin.y + fieldCenter(field.col, field.row).y * this.lattice.worldPerMm;
        // Beyond the map limit at 85° there is no data, there is sea there.
        if (y < 0 || y > 1) kind[i] = OCEAN;
        else if (this.#coast) {
          // Lakes and wide rivers still come from the tiles, but must not open a land bridge.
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

  /** LAND, OCEAN or LAKE, as it is in the plan. */
  #groundAt = (field: Field): number =>
    remember(this.#ground, `${field.col},${field.row}`, () => {
      const kind = this.#withoutRiver(field);
      if (kind !== LAKE) return kind;
      // Small lagoons right by the sea would look like a mistake as a single lake field.
      const isLake = (f: Field) => this.#withoutRiver(f) === LAKE;
      const lagoon = spread(field, isLake, MAX_LAGOON, MAX_LAGOON);
      if (lagoon.length > MAX_LAGOON) return LAKE;
      return lagoon.flatMap(({ col, row }) => neighbors(col, row)).some((f) => this.#withoutRiver(f) === OCEAN) ? OCEAN : LAKE;
    });

  /**
   * Identifier of a manageable lake, the same for all its fields; `null` for large ones and for wide rivers.
   */
  #lakeOf(field: Field): string | null {
    const key = ({ col, row }: Field) => `See ${col},${row}`;
    return remember(this.#lakes, key(field), () => {
      const lake = spread(field, (f) => this.#groundAt(f) === LAKE, MAX_LAKE, MAX_LAKE);
      const id = lake.length > MAX_LAKE ? null : lake.map(key).sort()[0]!;
      if (id) for (const f of lake) this.#lakes.set(key(f), id);
      return id;
    });
  }

  /** Wide rivers are inland water, short widenings without other water next to them stay land. */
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

  // ---------- Rivers ----------

  #isDry = (edge: EdgeKey): boolean => edgeFields(edge).every((f) => this.#groundAt(f) === LAND);

  /** River edges at this block, also through water. */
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

  /** In wide estuaries the list stops; the river then continues to the water. */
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

  /** Single edges between two bodies of water would look like a mistake. */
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

  /** River network at 100 %. */
  #net(id: BlockId): ReadonlySet<EdgeKey> {
    return remember(this.#nets, blockKey(id), () => this.#layNet(id, 1));
  }

  /** Edges of this network with the names from the tiles, '' for added pieces. */
  #namesIn(id: BlockId): ReadonlyMap<EdgeKey, readonly string[]> {
    return remember(this.#names, blockKey(id), () => {
      const names = new Map([...this.#net(id)].map((edge) => [edge, new Set<string>()]));
      for (const tile of this.#placed(id, RIVER_RING)) {
        for (const { name, edges } of names.size ? this.#snap(tile) : []) for (const edge of edges) names.get(edge)?.add(name);
      }
      return new Map([...names].map(([edge, found]) => [edge, found.size ? [...found] : ['']]));
    });
  }

  /** River network close up at 100 % at least, computed with the eight neighbouring blocks. */
  #layNet(id: BlockId, density: number): ReadonlySet<EdgeKey> {
    const ring = around(id, RIVER_RING);
    const tiles = this.#placed(id, RIVER_RING);
    const [left, top, size] = [ring.from.x * BLOCK, ring.from.y * BLOCK, (2 * RIVER_RING + 1) * BLOCK];
    const isInside = ({ col, row }: Field) => col >= left && row >= top && col < left + size && row < top + size;
    // The network asks for the same fields many times.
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
        // Measured only in the tiles around this block, otherwise the selection would depend on the path
        // taken so far.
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
    // At more than 100 %, shorter rivers stand on their own. The others now only connect, their gaps are
    // already closed.
    const others = measured.filter((c) => !isMain(c, 1)).map((c): Course => (isMain(c, density) ? { ...c, main: true } : { ...c, name: '', main: false }));
    if (others.some(({ main }) => main)) net = riverNet(others, isWet, isInside, share, net);
    return new Set([...net].filter((edge) => edgeFields(edge).some((f) => isIn(id, f))));
  }
}

const missing = (): never => {
  throw MISSING;
};

/** Value from the store; only remembered once it is computed completely. */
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

/** Connected fields from `start`, at most `steps` steps far; aborts above `most` fields. */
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
