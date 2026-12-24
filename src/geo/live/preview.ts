/**
 * Keeps the preview for the visible excerpt up to date: requests tiles, computes blocks from the centre
 * outwards and passes on every finished block once. Runs in the worker, but does not need it.
 */
import type { Field } from '../../core/hex.ts';
import { countryName } from '../borders.ts';
import { listedRivers, type ListedRiver } from '../large-rivers.ts';
import { DEFAULT_OPTIONS, type Density } from '../generate/types.ts';
import type { Services } from '../load.ts';
import { CountryMap } from './countries.ts';
import { blockKey, blocksOf, fieldUnder, type BlockRange, type Lattice } from './grid.ts';
import type { Lands } from './lands.ts';
import { LiveMap, needs, type Block, type Homeland } from './live-map.ts';
import { TileStore, type TileStats } from './tile-store.ts';

/** This many zoom levels stay computed in memory. */
const KEEP_LEVELS = 6;

/** What is currently visible. */
export interface View extends BlockRange, Partial<Density> {
  lattice: Lattice;
  /** Home countries (`Country.id`), everything else is abroad. Without them there is none. */
  home?: readonly string[] | null;
  /**
   * The receiver counts this up whenever it discards all blocks, those of other zoom levels too. Only with
   * this does nothing count as sent any more, even if the settings are the same again as before.
   */
  version?: number;
}

/** A plan on the grid, its first field lies at `corner`. */
export interface PlanArea {
  lattice: Lattice;
  corner: Field;
  cols: number;
  rows: number;
}

/** Land that is available as home. */
export interface CountryChoice {
  id: string;
  name: string;
}

export type LiveMessage =
  /**
   * `ms`: computing time of the block; `null` if it comes from memory. If `version` does not carry the
   * receiver's last number, the block was still on its way and no longer counts.
   */
  | { type: 'block'; lattice: string; version: number; block: Block; ms: number | null }
  | {
      type: 'state';
      lattice: string;
      version: number;
      /** Visible blocks that are still missing; at 0 the excerpt is finished. */
      missing: number;
      /** Why it does not go on; a new excerpt tries again. */
      error: string | null;
      tiles: TileStats;
    };

export interface PreviewInput {
  services: Services;
  /** Country areas, only asked for far out and with a home country. */
  lands: () => Promise<Lands>;
  rivers?: () => Promise<readonly ListedRiver[]>;
  send: (message: LiveMessage) => void;
}

interface Level {
  map: LiveMap;
  /** Only needed with a home country. */
  countries: CountryMap | null;
  /** Blocks the receiver already has, all with the settings of `Preview.#settings`. */
  sent: Set<string>;
  /** Computing time per block so far, including futile attempts; `null` once it was finished. */
  spent: Map<string, number | null>;
}

export class Preview {
  readonly tiles: TileStore;
  readonly #input: PreviewInput;
  readonly #levels = new Map<string, Level>();
  #view: View | null = null;
  #settings = '';
  #working = false;
  #again = false;

  constructor(input: PreviewInput) {
    this.#input = input;
    this.tiles = new TileStore(input.services, () => this.#wake());
  }

  /** New excerpt or other settings; the previous job no longer counts. */
  show(view: View): void {
    this.#view = view;
    const settings = settingsOf(view);
    // Right here and for all levels: the receiver no longer has the covered blocks either.
    if (settings !== this.#settings) for (const { sent } of this.#levels.values()) sent.clear();
    this.#settings = settings;
    this.tiles.focus();
    this.#wake();
  }

  /** The receiver has discarded these blocks, without an argument all of them; visible ones come again. */
  forget(lattice: string, blocks?: readonly string[]): void {
    const sent = this.#levels.get(lattice)?.sent;
    if (blocks) for (const key of blocks) sent?.delete(key);
    else sent?.clear();
    this.#wake();
  }

  /** Countries to which at least one field in a plan belongs, sorted by name. */
  async countriesIn({ lattice, corner, cols, rows }: PlanArea): Promise<CountryChoice[]> {
    const lands = await this.#input.lands();
    const map = new CountryMap(lattice, lands);
    const found = new Set<string | null>();
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) found.add(map.measured(fieldUnder(corner, col, row)));
    }
    return lands.countries
      // If two territories share the identifier, it is offered only once.
      .filter(({ id }) => found.delete(id))
      .map((country) => ({ id: country.id, name: countryName(country) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  }

  #wake(): void {
    this.#again = true;
    if (!this.#working) void this.#work();
  }

  async #work(): Promise<void> {
    this.#working = true;
    try {
      while (this.#again) {
        this.#again = false;
        if (this.#view) await this.#pass(this.#view);
      }
    } finally {
      this.#working = false;
    }
  }

  async #pass(view: View): Promise<void> {
    const { lattice: { id }, version = 0 } = view;
    const middle = { x: (view.from.x + view.to.x) / 2, y: (view.from.y + view.to.y) / 2 };
    const away = ({ x, y }: { x: number; y: number }) => Math.hypot(x - middle.x, y - middle.y);
    const report = (missing: number, error: string | null) =>
      this.#input.send({ type: 'state', lattice: id, version, missing, error, tiles: this.tiles.stats });
    const all = [...blocksOf(view)].sort((a, b) => away(a) - away(b));

    let level: Level;
    let homeland: Homeland | null = null;
    try {
      level = await this.#levelFor(view.lattice);
      if (view.home) {
        level.countries ??= new CountryMap(view.lattice, await this.#input.lands());
        homeland = { home: view.home, countries: level.countries };
      }
    } catch {
      return report(all.length, 'Die mitgelieferten Karten ließen sich nicht laden.');
    }
    if (this.#view !== view) return;
    if (level.map.setDensity(densityOf(view))) level.spent.clear();
    const open = all.filter((block) => !level.sent.has(blockKey(block)));
    for (const block of open) level.map.request(block);
    let missing = open.length;
    for (const id of open) {
      const key = blockKey(id);
      const before = level.spent.get(key);
      const began = performance.now();
      const block = level.map.block(id, homeland);
      const ms = before === null ? null : (before ?? 0) + performance.now() - began;
      level.spent.set(key, block ? null : ms);
      if (!block) continue;
      this.#input.send({ type: 'block', lattice: view.lattice.id, version, block, ms });
      level.sent.add(key);
      missing--;
      // Accept new messages between two blocks.
      await breathe();
      if (this.#view !== view) return;
    }
    const failed = missing > 0 && this.tiles.stats.failed > 0;
    report(missing, failed ? 'Einige Kartendaten ließen sich nicht laden.' : null);
  }

  async #levelFor(lattice: Lattice): Promise<Level> {
    const known = this.#levels.get(lattice.id);
    if (known) {
      this.#levels.delete(lattice.id);
      this.#levels.set(lattice.id, known);
      return known;
    }
    const wanted = needs(lattice);
    const [lands, rivers] = await Promise.all([
      wanted.lands ? this.#input.lands() : null,
      wanted.rivers ? (this.#input.rivers ?? listedRivers)() : null,
    ]);
    const level: Level = { map: new LiveMap(lattice, this.tiles, { lands, rivers }), countries: null, sent: new Set(), spent: new Map() };
    this.#levels.set(lattice.id, level);
    if (this.#levels.size > KEEP_LEVELS) this.#levels.delete(this.#levels.keys().next().value!);
    return level;
  }
}

/** Everything that blocks depend on besides the location. */
const settingsOf = (view: View): string => JSON.stringify([view.version ?? 0, view.home ?? null, densityOf(view)]);

const densityOf = ({ hillDensity = DEFAULT_OPTIONS.hillDensity, riverDensity = DEFAULT_OPTIONS.riverDensity }: View): Density => ({
  hillDensity,
  riverDensity,
});

/** Short pause without the 4 ms minimum delay of `setTimeout`. */
const breathe = (): Promise<void> =>
  new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(0);
  });
