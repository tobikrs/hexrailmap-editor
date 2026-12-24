/**
 * Kachelspeicher der Vorschau. Er lädt nur, wonach gefragt wird, höchstens sechs Kacheln zugleich.
 * Bei einem neuen Ausschnitt verfallen Anfragen, die noch warten. Netz und Bilder kommen von außen.
 */
import { ELEVATION_TILE } from '../elevation.ts';
import { ELEVATION_URL, tileTemplate, tileUrl, type Services } from '../load.ts';
import type { TileId } from '../tiles.ts';
import type { LiveTiles } from './live-map.ts';
import { readMapTile, type MapTile } from './map-tile.ts';

const PARALLEL_REQUESTS = 6;
/** Ein zweiter Versuch hilft bei kurzen Aussetzern. */
const ATTEMPTS = 2;
/** So viele Einträge bleiben im Speicher: rohe Dateien, gelesene Kartenkacheln, gelesene Höhenkacheln. */
const KEEP = { files: 300, maps: 250, heights: 120 };

interface Task {
  /** Kacheln der Vorschau zuerst, der fertige Plan darf warten. */
  live: boolean;
  run(): Promise<void>;
}

export interface TileStats {
  /** Geladene Dateien und ihre Größe in Bytes. */
  files: number;
  bytes: number;
  /** Kacheln der Vorschau, die auch beim zweiten Versuch nicht kamen; nach `focus` geht es neu los. */
  failed: number;
  /** Davon Höhenkacheln. */
  failedHeights: number;
  /** Laufende und wartende Anfragen. */
  open: number;
}

export class TileStore implements LiveTiles {
  readonly #services: Services;
  readonly #onChange: () => void;
  readonly #files = new Recent<Uint8Array | null>(KEEP.files);
  readonly #maps = new Recent<MapTile>(KEEP.maps);
  readonly #heights = new Recent<Float32Array | null>(KEEP.heights);
  /** Wartende Anfragen; der Schlüssel verhindert doppelte. */
  readonly #waiting = new Map<string, Task>();
  readonly #reading = new Set<string>();
  readonly #downloads = new Map<string, { round: number; bytes: Promise<Uint8Array | null> }>();
  readonly #failed = new Set<string>();
  /** Counts the views. A request that started for an earlier one may fail without blocking the current one. */
  #round = 0;
  #active = 0;
  #loaded = { files: 0, bytes: 0 };
  #template: string | null = null;

  /** `onChange` meldet jede Kachel, die gekommen oder endgültig ausgeblieben ist. */
  constructor(services: Services, onChange: () => void = () => {}) {
    this.#services = services;
    this.#onChange = onChange;
  }

  get stats(): TileStats {
    const failedHeights = [...this.#failed].filter((key) => key.startsWith('höhe ')).length;
    return { ...this.#loaded, failed: this.#failed.size, failedHeights, open: this.#active + this.#waiting.size };
  }

  map(id: TileId): MapTile | undefined {
    const tile = wrapped(id);
    return this.#need(`karte ${nameOf(tile)}`, this.#maps, async () => {
      const bytes = await this.#download(tileUrl(await this.#tileTemplate(), tile));
      return readMapTile(tile, bytes ?? new Uint8Array());
    });
  }

  heights(id: TileId): Float32Array | null | undefined {
    const tile = wrapped(id);
    return this.#need(`höhe ${nameOf(tile)}`, this.#heights, async () => {
      const bytes = await this.#download(tileUrl(ELEVATION_URL, tile));
      return bytes && readHeights(await this.#services.decodePng(bytes));
    });
  }

  /** Neuer Ausschnitt: Was noch wartet, verfällt, was gescheitert ist, darf es noch einmal versuchen. */
  focus(): void {
    for (const [key, task] of this.#waiting) if (task.live) this.#waiting.delete(key);
    this.#failed.clear();
    this.#round++;
  }

  /** Eine Datei für den fertigen Plan, passend zu `Services.get`. Sie teilt sich den Speicher mit der Vorschau. */
  get = (url: string, signal?: AbortSignal): Promise<Uint8Array | null> =>
    new Promise((resolve, reject) => {
      signal?.throwIfAborted();
      const known = this.#files.get(url);
      if (known !== undefined) return resolve(known);
      const key = `datei ${url} ${++count}`;
      signal?.addEventListener('abort', () => {
        this.#waiting.delete(key);
        reject(signal.reason);
      });
      this.#waiting.set(key, { live: false, run: () => this.#download(url).then(resolve, reject) });
      this.#next();
    });

  #need<T>(key: string, cache: Recent<T>, load: () => Promise<T>): T | undefined {
    const known = cache.get(key);
    if (known !== undefined) return known;
    if (this.#waiting.has(key) || this.#reading.has(key) || this.#failed.has(key)) return undefined;
    this.#waiting.set(key, {
      live: true,
      run: async () => {
        this.#reading.add(key);
        const round = this.#round;
        try {
          cache.set(key, await load());
        } catch {
          if (round === this.#round) this.#failed.add(key);
        } finally {
          this.#reading.delete(key);
          this.#onChange();
        }
      },
    });
    // Erst sammeln, dann laden: Bis dahin kann sich der Ausschnitt noch ändern.
    queueMicrotask(this.#next);
    return undefined;
  }

  #next = (): void => {
    while (this.#active < PARALLEL_REQUESTS && this.#waiting.size > 0) {
      const all = [...this.#waiting];
      const [key, task] = all.find(([, t]) => t.live) ?? all[0]!;
      this.#waiting.delete(key);
      this.#active++;
      void task.run().finally(() => {
        this.#active--;
        this.#next();
      });
    }
  };

  #download(url: string): Promise<Uint8Array | null> {
    const known = this.#files.get(url);
    if (known !== undefined) return Promise.resolve(known);
    const running = this.#downloads.get(url);
    // A failure from an earlier view says nothing about the current one: ask again.
    if (running) return running.round === this.#round ? running.bytes : running.bytes.catch(() => this.#download(url));
    const bytes = this.#fetch(url).finally(() => this.#downloads.delete(url));
    this.#downloads.set(url, { round: this.#round, bytes });
    return bytes;
  }

  async #fetch(url: string): Promise<Uint8Array | null> {
    for (let attempt = 1; ; attempt++) {
      try {
        const bytes = await this.#services.get(url);
        this.#loaded = { files: this.#loaded.files + 1, bytes: this.#loaded.bytes + (bytes?.length ?? 0) };
        this.#files.set(url, bytes);
        return bytes;
      } catch (error) {
        if (attempt === ATTEMPTS) throw error;
      }
    }
  }

  async #tileTemplate(): Promise<string> {
    this.#template ??= await tileTemplate({ ...this.#services, get: (url) => this.#download(url) });
    return this.#template;
  }
}

let count = 0;

/** Jenseits der Datumsgrenze liegt dieselbe Kachel wie auf der anderen Seite. */
const wrapped = ({ z, x, y }: TileId): TileId => ({ z, x: ((x % 2 ** z) + 2 ** z) % 2 ** z, y });
const nameOf = ({ z, x, y }: TileId): string => `${z}/${x}/${y}`;

/** Meter aus den Farben einer Terrarium-Kachel. */
function readHeights(pixels: Uint8Array | Uint8ClampedArray): Float32Array {
  const heights = new Float32Array(ELEVATION_TILE ** 2);
  for (let i = 0; i < heights.length; i++) {
    heights[i] = pixels[4 * i]! * 256 + pixels[4 * i + 1]! + pixels[4 * i + 2]! / 256 - 32768;
  }
  return heights;
}

/** Behält die zuletzt benutzten Einträge. */
class Recent<T> {
  readonly #entries = new Map<string, T>();
  readonly #size: number;
  constructor(size: number) {
    this.#size = size;
  }
  get(key: string): T | undefined {
    const value = this.#entries.get(key);
    if (value === undefined) return undefined;
    this.#entries.delete(key);
    this.#entries.set(key, value);
    return value;
  }
  set(key: string, value: T): void {
    this.#entries.delete(key);
    this.#entries.set(key, value);
    if (this.#entries.size > this.#size) this.#entries.delete(this.#entries.keys().next().value!);
  }
}
