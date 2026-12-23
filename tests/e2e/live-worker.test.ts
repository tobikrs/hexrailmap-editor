/** Worker der Live-Vorschau im Browser: gleiche Blöcke wie die Rechnung in Node. Kartendaten sind gespeichert. */
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { Route } from 'playwright-core';
import { cacheName, offlineServices, readBundle } from '../../scripts/node-services.ts';
import { PREVIEWS } from '../../scripts/referenzgegenden.ts';
import { previewBlocks } from '../../scripts/vorschau-daten.ts';
import { blockKey } from '../../src/geo/live/grid.ts';
import type { Block } from '../../src/geo/live/live-map.ts';
import { planBlocks } from '../../src/geo/live/plan.ts';
import type { LiveMessage, View } from '../../src/geo/live/preview.ts';
import { startApp, type App } from './helper.ts';

let app: App;
let files: ReadonlyMap<string, Uint8Array> = new Map();
let offline = false;

beforeAll(async () => {
  app = await startApp();
  await app.page.route(/openfreemap|amazonaws/, (route: Route) => {
    const url = route.request().url();
    const bytes = files.get(cacheName(url));
    if (offline || !bytes) return route.abort('internetdisconnected');
    const contentType = url.endsWith('.png') ? 'image/png' : url.endsWith('/planet') ? 'application/json' : 'application/x-protobuf';
    return route.fulfill({
      status: bytes.length ? 200 : 404,
      body: Buffer.from(bytes),
      contentType,
      headers: { 'access-control-allow-origin': '*' },
    });
  });
});
afterAll(() => app?.close());

/** Zeigt dem Worker einen Ausschnitt und wartet, bis er fertig ist oder aufgibt. */
const show = (view: View) =>
  app.page.evaluate(
    (view) =>
      new Promise<{ blocks: Block[]; error: string | null }>((resolve, reject) => {
        const holder = window as unknown as { liveWorker?: Worker };
        // Als Variable, damit TypeScript den Pfad des Entwicklungsservers nicht auflöst.
        const path = '/src/ui/live-worker.ts';
        const worker = (holder.liveWorker ??= new Worker(path, { type: 'module' }));
        const blocks: Block[] = [];
        worker.onerror = (event) => reject(new Error(event.message || 'Worker startet nicht'));
        worker.onmessage = ({ data }: MessageEvent<LiveMessage>) => {
          if (data.lattice !== view.lattice.id) return;
          if (data.type === 'block') blocks.push(data.block);
          else if (data.error || data.missing === 0) resolve({ blocks, error: data.error });
        };
        worker.postMessage({ type: 'show', view });
      }),
    view,
  );

test.each([
  ['hamburg', ['hamburg.kacheln', 'hamburg.vorschau']],
  ['europa', ['europa.vorschau']],
])('%s: Blöcke wie in Node', async (id, bundles) => {
  const { lattice, corner, cols, rows } = PREVIEWS.find((p) => p.id === id)!;
  const read = await Promise.all(bundles.map((name) => readBundle(new URL(`../fixtures/${name}.gz`, import.meta.url).pathname)));
  files = new Map(read.flatMap((bundle) => [...bundle]));
  const range = planBlocks(corner, cols, rows);
  const expected = await previewBlocks(lattice, range, offlineServices(files));

  if (id === 'hamburg') {
    // Ohne Netz meldet der Worker den Grund, ein neuer Versuch holt alles nach.
    offline = true;
    expect(await show({ lattice, ...range })).toMatchObject({ blocks: [], error: expect.stringContaining('') });
    offline = false;
  }
  const { blocks, error } = await show({ lattice, ...range });
  expect(error).toBeNull();
  expect(new Map(blocks.map((block) => [blockKey(block), block]))).toEqual(expected.blocks);
  // Schon Gesendetes kommt nicht noch einmal.
  expect(await show({ lattice, ...range })).toEqual({ blocks: [], error: null });
});
