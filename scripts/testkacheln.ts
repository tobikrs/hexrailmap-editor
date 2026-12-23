/**
 * Speichert die Kartendaten der Referenzgegenden als Testdaten: `tests/fixtures/<gegend>.kacheln.gz`
 * und dazu, was die Vorschau braucht: `<gegend>.vorschau.gz`. Behält nur die Kartenschichten und
 * Namen, die der Generator liest. Zusammen sind höchstens 10 MB vereinbart. Aufruf: node scripts/testkacheln.ts, mit `--vorschau` nur deren Dateien, auch einzeln: `--vorschau schaeren`.
 */
import { statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { loadGeoData, type Services } from '../src/geo/load.ts';
import { blocksOf } from '../src/geo/live/grid.ts';
import { needs } from '../src/geo/live/live-map.ts';
import { loadPlanData, planBlocks } from '../src/geo/live/plan.ts';
import { NAME_FIELDS } from '../src/geo/names.ts';
import { cachedServices, cacheName, readBundle } from './node-services.ts';
import { PREVIEWS, REGIONS } from './referenzgegenden.ts';
import { countryId, partOf, previewBlocks } from './vorschau-daten.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const LAYERS = ['water', 'waterway', 'place', 'transportation', 'boundary'];
/** Die Vorschau zeigt keine Orte, und die Grenzen kommen aus den Länderflächen. */
const PREVIEW_LAYERS = ['water', 'waterway'];
/** Für die Küste des fertigen Plans; bewohnte Inseln bleiben auch winzig erhalten. */
const COAST_LAYERS = [...PREVIEW_LAYERS, 'place'];

/** Felder einer Protobuf-Nachricht als [Nummer, Rohbytes mit Kopf, Inhalt]. */
function* fields(bytes: Uint8Array): Generator<[number, Uint8Array, Uint8Array]> {
  const reader = new PbfReader(bytes);
  while (reader.pos < bytes.length) {
    const start = reader.pos;
    const tag = reader.readVarint();
    const isBytes = (tag & 7) === 2;
    let content = new Uint8Array();
    if (isBytes) {
      const end = reader.readVarint() + reader.pos;
      content = bytes.slice(reader.pos, end);
      reader.pos = end;
    } else reader.skip(tag);
    yield [tag >> 3, bytes.subarray(start, reader.pos), content];
  }
}

const varint = (value: number): number[] =>
  value < 128 ? [value] : [(value & 127) | 128, ...varint(value >> 7)];

const block = (field: number, body: Uint8Array): Uint8Array =>
  Buffer.concat([new Uint8Array([(field << 3) | 2, ...varint(body.length)]), body]);

/** Kachelschicht ohne Namen in Sprachen, die der Generator nicht liest. Alles andere bleibt gleich. */
function withoutForeignNames(inner: readonly [number, Uint8Array, Uint8Array][]): Uint8Array {
  const only = (field: number) => inner.filter(([n]) => n === field).map(([, , content]) => content);
  const [keys, values] = [only(3), only(4)];
  const wanted = keys.map((key) => new TextDecoder().decode(key)).map((key) => !key.startsWith('name') || NAME_FIELDS.includes(key));
  const [newKeys, newValues] = [new Map<number, number>(), new Map<number, number>()];
  const numberOf = (map: Map<number, number>, old: number) => map.get(old) ?? (map.set(old, map.size), map.size - 1);
  const parts = inner.flatMap(([n, raw, content]): Uint8Array[] => {
    if (n === 3 || n === 4) return [];
    if (n !== 2) return [raw];
    const feature = [...fields(content)].map(([m, rawPart, tags]) => {
      if (m !== 2) return rawPart;
      const reader = new PbfReader(tags);
      const kept: number[] = [];
      while (reader.pos < tags.length) {
        const [key, value] = [reader.readVarint(), reader.readVarint()];
        if (wanted[key]) kept.push(...varint(numberOf(newKeys, key)), ...varint(numberOf(newValues, value)));
      }
      return block(2, new Uint8Array(kept));
    });
    return [block(2, Buffer.concat(feature))];
  });
  return Buffer.concat([
    ...parts,
    ...[...newKeys.keys()].map((old) => block(3, keys[old]!)),
    ...[...newValues.keys()].map((old) => block(4, values[old]!)),
  ]);
}

function slim(bytes: Uint8Array, wanted: readonly string[]): Uint8Array {
  const { layers } = new VectorTile(new PbfReader(bytes));
  const parts: Uint8Array[] = [];
  for (const [, , layer] of fields(bytes)) {
    const inner = [...fields(layer)];
    const name = new TextDecoder().decode(inner.find(([n]) => n === 1)?.[2]);
    if (!wanted.includes(name)) continue;
    // Von den Verkehrswegen nur die Fähren.
    let index = 0;
    const kept = inner.filter(
      ([n]) => n !== 2 || name !== 'transportation' || layers[name]!.feature(index++).properties['class'] === 'ferry',
    );
    parts.push(block(3, withoutForeignNames(kept)));
  }
  return Buffer.concat(parts);
}

type Files = Map<string, Uint8Array>;

/** Merkt sich alles, was `load` abruft, außer den Dateien in `known`. */
async function record(
  load: (services: Services) => Promise<unknown>,
  layers: readonly string[] = LAYERS,
  known: Files = new Map(),
): Promise<Files> {
  const files: Files = new Map();
  const source = cachedServices(`${root}referenz/kacheln/`);
  await load({
    ...source,
    async get(url, signal) {
      const bytes = await source.get(url, signal);
      const name = cacheName(url);
      if (!known.has(name)) files.set(name, !bytes ? new Uint8Array() : url.endsWith('.pbf') ? slim(bytes, layers) : bytes);
      return bytes;
    },
  });
  return files;
}

let total = 0;
function save(name: string, files: Files): void {
  const names = [...files.keys()].sort();
  const header = JSON.stringify(names.map((n) => [n, files.get(n)!.length]));
  const path = `${root}tests/fixtures/${name}.gz`;
  writeFileSync(
    path,
    gzipSync(Buffer.concat([Buffer.from(`${header}\n`), ...names.map((n) => files.get(n)!)]), { level: 9 }),
  );
  const size = statSync(path).size;
  total += size;
  console.log(`${name}: ${names.length} Dateien, ${(size / 1e6).toFixed(2)} MB`);
}

if (!process.argv.includes('--vorschau')) {
  for (const region of REGIONS) save(`${region.id}.kacheln`, await record((services) => loadGeoData(region, services)));
}
// Für die Vorschau nur, was der fertige Plan nicht ohnehin lädt.
const wanted = process.argv.slice(2).filter((a) => !a.startsWith('--'));
for (const { id, lattice, corner, cols, rows, frame, homes } of PREVIEWS.filter((p) => wanted.length === 0 || wanted.includes(p.id))) {
  const isRegion = REGIONS.some((r) => r.id === id);
  // Nah dran formt der fertige Plan die Küste aus eigenen Kacheln, weit draußen genügt die Vorschau.
  const own: Files = isRegion || needs(lattice).lands ? new Map() : await record((services) => loadPlanData(frame, services), COAST_LAYERS);
  const known = isRegion ? await readBundle(`${root}tests/fixtures/${id}.kacheln.gz`) : own;
  const preview = await record(
    async (services) => {
      // An Grenzen fragt ein Block auch nach dem Wasser nebenan.
      for (const home of [null, ...homes]) await partOf(lattice, corner, cols, rows, services, { home: home && [countryId(home)] });
      // Bei anderen Hügeln fragt die Regel manchmal in einem weiteren Umkreis.
      for (const density of [0.5, 2]) await partOf(lattice, corner, cols, rows, services, { hillDensity: density, riverDensity: density });
      // Bei weniger Flüssen zählt deren Länge auch außerhalb. Welche Kacheln das braucht, hängt davon ab,
      // welcher Block zuerst kommt, deshalb jeder einmal für sich.
      for (const b of blocksOf(planBlocks(corner, cols, rows))) await previewBlocks(lattice, { from: b, to: b }, services, { hillDensity: 0, riverDensity: 0.5 });
    },
    PREVIEW_LAYERS,
    known,
  );
  save(`${id}.vorschau`, new Map([...own, ...preview]));
}
console.log(`Zusammen ${(total / 1e6).toFixed(2)} MB`);
