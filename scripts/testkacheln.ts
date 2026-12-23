/**
 * Speichert die Kartendaten der Referenzgegenden als Testdaten: `tests/fixtures/<gegend>.kacheln.gz`.
 * Behält nur die Kartenschichten, die der Generator liest. Aufruf: node scripts/testkacheln.ts
 */
import { statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { loadGeoData, type Services } from '../src/geo/load.ts';
import { cachedServices, cacheName } from './node-services.ts';
import { REGIONS } from './referenzgegenden.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const LAYERS = ['water', 'waterway', 'place', 'transportation', 'boundary'];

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

function slim(bytes: Uint8Array): Uint8Array {
  const { layers } = new VectorTile(new PbfReader(bytes));
  const parts: Uint8Array[] = [];
  for (const [, raw, layer] of fields(bytes)) {
    const inner = [...fields(layer)];
    const name = new TextDecoder().decode(inner.find(([n]) => n === 1)?.[2]);
    if (!LAYERS.includes(name)) continue;
    if (name !== 'transportation') {
      parts.push(raw);
      continue;
    }
    // Von den Verkehrswegen nur die Fähren.
    let index = 0;
    const kept = inner.filter(
      ([n]) => n !== 2 || layers[name]!.feature(index++).properties['class'] === 'ferry',
    );
    const body = Buffer.concat(kept.map(([, part]) => part));
    parts.push(new Uint8Array([(3 << 3) | 2, ...varint(body.length)]), body);
  }
  return Buffer.concat(parts);
}

let total = 0;
for (const region of REGIONS) {
  const files = new Map<string, Uint8Array>();
  const source = cachedServices(`${root}referenz/kacheln/`);
  const recording: Services = {
    ...source,
    async get(url, signal) {
      const bytes = await source.get(url, signal);
      files.set(cacheName(url), !bytes ? new Uint8Array() : url.endsWith('.pbf') ? slim(bytes) : bytes);
      return bytes;
    },
  };
  await loadGeoData(region, recording);
  const names = [...files.keys()].sort();
  const header = JSON.stringify(names.map((name) => [name, files.get(name)!.length]));
  const path = `${root}tests/fixtures/${region.id}.kacheln.gz`;
  writeFileSync(
    path,
    gzipSync(Buffer.concat([Buffer.from(`${header}\n`), ...names.map((n) => files.get(n)!)]), { level: 9 }),
  );
  const size = statSync(path).size;
  total += size;
  console.log(`${region.id}: ${names.length} Dateien, ${(size / 1e6).toFixed(2)} MB`);
}
console.log(`Zusammen ${(total / 1e6).toFixed(2)} MB`);
