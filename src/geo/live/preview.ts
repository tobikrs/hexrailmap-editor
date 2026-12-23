/**
 * Hält die Vorschau für den sichtbaren Ausschnitt aktuell: fordert Kacheln an, rechnet Blöcke von der
 * Mitte nach außen und gibt jeden fertigen Block einmal weiter. Läuft im Worker, braucht ihn aber nicht.
 */
import type { Field } from '../../core/hex.ts';
import { countryName } from '../borders.ts';
import { listedRivers, type ListedRiver } from '../large-rivers.ts';
import type { Services } from '../load.ts';
import { CountryMap } from './countries.ts';
import { blockKey, blocksOf, fieldUnder, type BlockRange, type Lattice } from './grid.ts';
import type { Lands } from './lands.ts';
import { LiveMap, needs, type Block, type Homeland } from './live-map.ts';
import { TileStore, type TileStats } from './tile-store.ts';

/** So viele Zoomstufen bleiben gerechnet im Speicher. */
const KEEP_LEVELS = 6;

/** Was gerade zu sehen ist. */
export interface View extends BlockRange {
  lattice: Lattice;
  /** Heimatländer (`Country.id`), alles andere ist Ausland. Ohne Angabe gibt es keines. */
  home?: readonly string[] | null;
}

/** Ein Plan auf dem Gitter, sein erstes Feld liegt bei `corner`. */
export interface PlanArea {
  lattice: Lattice;
  corner: Field;
  cols: number;
  rows: number;
}

/** Land, das als Heimat zur Wahl steht. */
export interface CountryChoice {
  id: string;
  name: string;
}

export type LiveMessage =
  /** `ms`: Rechenzeit des Blocks; `null`, wenn er aus dem Speicher kommt. */
  | { type: 'block'; lattice: string; block: Block; ms: number | null }
  | {
      type: 'state';
      lattice: string;
      /** Sichtbare Blöcke, die noch fehlen; bei 0 ist der Ausschnitt fertig. */
      missing: number;
      /** Warum es nicht weitergeht; ein neuer Ausschnitt versucht es noch einmal. */
      error: string | null;
      tiles: TileStats;
    };

export interface PreviewInput {
  services: Services;
  /** Länderflächen, erst weit draußen und mit Heimatland gefragt. */
  lands: () => Promise<Lands>;
  rivers?: () => Promise<readonly ListedRiver[]>;
  send: (message: LiveMessage) => void;
}

interface Level {
  map: LiveMap;
  /** Erst mit Heimatland gebraucht. */
  countries: CountryMap | null;
  /** Blöcke, die der Empfänger schon hat, und das Heimatland, mit dem er sie bekam. */
  sent: Set<string>;
  home: string;
  /** Bisherige Rechenzeit je Block, auch über vergebliche Anläufe; `null`, sobald er fertig war. */
  spent: Map<string, number | null>;
}

export class Preview {
  readonly tiles: TileStore;
  readonly #input: PreviewInput;
  readonly #levels = new Map<string, Level>();
  #view: View | null = null;
  #working = false;
  #again = false;

  constructor(input: PreviewInput) {
    this.#input = input;
    this.tiles = new TileStore(input.services, () => this.#wake());
  }

  /** Neuer Ausschnitt oder anderes Heimatland; der vorige gilt nicht mehr. */
  show(view: View): void {
    this.#view = view;
    this.tiles.focus();
    this.#wake();
  }

  /** Der Empfänger hat diese Blöcke verworfen, ohne Angabe alle; sichtbare kommen noch einmal. */
  forget(lattice: string, blocks?: readonly string[]): void {
    const sent = this.#levels.get(lattice)?.sent;
    if (blocks) for (const key of blocks) sent?.delete(key);
    else sent?.clear();
    this.#wake();
  }

  /** Länder, zu denen in einem Plan mindestens ein Feld gehört, nach Namen sortiert. */
  async countriesIn({ lattice, corner, cols, rows }: PlanArea): Promise<CountryChoice[]> {
    const lands = await this.#input.lands();
    const map = new CountryMap(lattice, lands);
    const found = new Set<string | null>();
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) found.add(map.measured(fieldUnder(corner, col, row)));
    }
    return lands.countries
      // Teilen sich zwei Gebiete die Kennung, steht sie nur einmal zur Wahl.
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
    const { id } = view.lattice;
    const middle = { x: (view.from.x + view.to.x) / 2, y: (view.from.y + view.to.y) / 2 };
    const away = ({ x, y }: { x: number; y: number }) => Math.hypot(x - middle.x, y - middle.y);
    const report = (missing: number, error: string | null) =>
      this.#input.send({ type: 'state', lattice: id, missing, error, tiles: this.tiles.stats });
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
    const home = JSON.stringify(view.home ?? null);
    if (level.home !== home) level.sent.clear();
    level.home = home;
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
      this.#input.send({ type: 'block', lattice: view.lattice.id, block, ms });
      level.sent.add(key);
      missing--;
      // Zwischen zwei Blöcken neue Nachrichten annehmen.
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
    const level: Level = { map: new LiveMap(lattice, this.tiles, { lands, rivers }), countries: null, sent: new Set(), home: '', spent: new Map() };
    this.#levels.set(lattice.id, level);
    if (this.#levels.size > KEEP_LEVELS) this.#levels.delete(this.#levels.keys().next().value!);
    return level;
  }
}

/** Kurze Pause ohne die 4 ms Mindestwartezeit von `setTimeout`. */
const breathe = (): Promise<void> =>
  new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(0);
  });
