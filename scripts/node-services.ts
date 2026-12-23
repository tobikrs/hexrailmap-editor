// Netz und PNG-Dekodierung für Skripte und Tests in Node, mit Zwischenspeicher auf der Platte.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync, inflateSync } from 'node:zlib';
import type { Services } from '../src/geo/load.ts';

/** Dateiname zu einer Adresse: lesbar, ohne Datum der Kacheln. */
export function cacheName(url: string): string {
  const { hostname, pathname, search } = new URL(url);
  const path = pathname.replace(/\/planet\/\d+_\d+_pt\//, '/planet/').replace(/[^\w.]+/g, '_');
  const query = search && `_${createHash('sha1').update(search).digest('hex').slice(0, 8)}`;
  return `${hostname.split('.')[0]}${path}${query}`;
}

export function cachedServices(directory: string): Services {
  return {
    decodePng: async (bytes) => decodePng(bytes),
    async get(url, signal) {
      const file = join(directory, cacheName(url));
      if (existsSync(file)) {
        const bytes = await readFile(file);
        return bytes.length ? new Uint8Array(bytes) : null;
      }
      const response = await fetch(url, signal ? { signal } : {});
      if (response.status !== 404 && !response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
      const bytes = response.ok ? new Uint8Array(await response.arrayBuffer()) : new Uint8Array();
      await mkdir(directory, { recursive: true });
      await writeFile(file, bytes);
      return bytes.length ? bytes : null;
    },
  };
}

/** Dateien aus `<gegend>.kacheln.gz`, siehe `testkacheln.ts`. Schlüssel wie bei `cacheName`. */
export async function readBundle(path: string): Promise<Map<string, Uint8Array>> {
  const bytes = gunzipSync(await readFile(path));
  const line = bytes.indexOf(10);
  const files = new Map<string, Uint8Array>();
  let at = line + 1;
  for (const [name, length] of JSON.parse(bytes.toString('utf8', 0, line)) as [string, number][]) {
    files.set(name, new Uint8Array(bytes.subarray(at, at + length)));
    at += length;
  }
  return files;
}

/** Nur gespeicherte Antworten, nie das Netz. */
export function offlineServices(files: ReadonlyMap<string, Uint8Array>): Services {
  return {
    decodePng: async (bytes) => decodePng(bytes),
    async get(url) {
      const bytes = files.get(cacheName(url));
      if (!bytes) throw new Error(`Nicht gespeichert: ${url}`);
      return bytes.length ? bytes : null;
    },
  };
}

/** PNG mit 8 Bit je Kanal, ohne Zeilensprung: so liefert der Höhendienst seine Kacheln. */
export function decodePng(bytes: Uint8Array): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let width = 0;
  let height = 0;
  let channels = 0;
  const data: Uint8Array[] = [];
  for (let at = 8; at < bytes.length; ) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = view.getUint32(at + 8);
      height = view.getUint32(at + 12);
      channels = body[9] === 6 ? 4 : 3;
      if (body[8] !== 8 || (body[9] !== 2 && body[9] !== 6) || body[12] !== 0) {
        throw new Error('PNG-Format nicht unterstützt');
      }
    } else if (type === 'IDAT') data.push(body);
    at += length + 12;
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * channels;
  const lines = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x;
      const left = x >= channels ? lines[i - channels]! : 0;
      const up = y > 0 ? lines[i - stride]! : 0;
      const corner = x >= channels && y > 0 ? lines[i - stride - channels]! : 0;
      const guess =
        filter === 1 ? left : filter === 2 ? up : filter === 3 ? (left + up) >> 1 : filter === 4 ? paeth(left, up, corner) : 0;
      lines[i] = raw[y * (stride + 1) + 1 + x]! + guess;
    }
  }
  if (channels === 4) return lines;
  const rgba = new Uint8Array(width * height * 4).fill(255);
  for (let i = 0; i < width * height; i++) rgba.set(lines.subarray(3 * i, 3 * i + 3), 4 * i);
  return rgba;
}

function paeth(a: number, b: number, c: number): number {
  const [pa, pb, pc] = [Math.abs(b - c), Math.abs(a - c), Math.abs(a + b - 2 * c)];
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}
