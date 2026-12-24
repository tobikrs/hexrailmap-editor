/**
 * Worker of the live preview in the browser: the same blocks as the computation in Node. Map data are stored.
 */
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { Route } from 'playwright-core';
import { cacheName, offlineServices, readBundle } from '../../scripts/node-services.ts';
import { PREVIEWS } from '../../scripts/referenzgegenden.ts';
import { countryId, previewBlocks } from '../../scripts/vorschau-daten.ts';
import { blockKey } from '../../src/geo/live/grid.ts';
import type { Block } from '../../src/geo/live/live-map.ts';
import { planBlocks } from '../../src/geo/live/plan.ts';
import type { CountryChoice, LiveMessage, PlanArea, View } from '../../src/geo/live/preview.ts';
import type { CountriesMessage } from '../../src/geo/live/worker.ts';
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

/** Shows the worker an excerpt and waits until it is finished or gives up. */
const show = (view: View) =>
  app.page.evaluate(
    (view) =>
      new Promise<{ blocks: Block[]; error: string | null }>((resolve, reject) => {
        const holder = window as unknown as { liveWorker?: Worker };
        // As a variable, so that TypeScript does not resolve the path of the development server.
        const path = '/src/ui/live-worker.ts';
        const worker = (holder.liveWorker ??= new Worker(path, { type: 'module' }));
        const blocks: Block[] = [];
        worker.onerror = (event) => reject(new Error(event.message || 'Worker startet nicht'));
        worker.onmessage = ({ data }: MessageEvent<LiveMessage | CountriesMessage>) => {
          if (data.type === 'countries' || data.lattice !== view.lattice.id) return;
          // Still from an earlier attempt: every failed tile reports on its own.
          if (data.version !== (view.version ?? 0)) return;
          if (data.type === 'block') blocks.push(data.block);
          else if (data.error || data.missing === 0) resolve({ blocks, error: data.error });
        };
        worker.postMessage({ type: 'show', view });
      }),
    view,
  );

/** Asks the same worker for the countries of a plan. */
const countries = (area: PlanArea) =>
  app.page.evaluate(
    (area) =>
      new Promise<CountryChoice[] | null>((resolve) => {
        const worker = (window as unknown as { liveWorker: Worker }).liveWorker;
        worker.onmessage = ({ data }: MessageEvent<LiveMessage | CountriesMessage>) => {
          if (data.type === 'countries' && data.id === 1) resolve(data.countries);
        };
        worker.postMessage({ type: 'countries', id: 1, area });
      }),
    area,
  );

test.each([
  ['hamburg', ['hamburg.kacheln', 'hamburg.vorschau']],
  ['europa', ['europa.vorschau']],
])('%s: blocks as in Node', async (id, bundles) => {
  const { lattice, corner, cols, rows, homes } = PREVIEWS.find((p) => p.id === id)!;
  const read = await Promise.all(bundles.map((name) => readBundle(new URL(`../fixtures/${name}.gz`, import.meta.url).pathname)));
  files = new Map(read.flatMap((bundle) => [...bundle]));
  const range = planBlocks(corner, cols, rows);
  const expected = await previewBlocks(lattice, range, offlineServices(files));

  if (id === 'hamburg') {
    // Without network the worker reports the reason, a new attempt fetches everything.
    offline = true;
    expect(await show({ lattice, ...range })).toMatchObject({ blocks: [], error: expect.stringContaining('') });
    offline = false;
  }
  const view = { lattice, ...range, version: 1 };
  const { blocks, error } = await show(view);
  expect(error).toBeNull();
  expect(new Map(blocks.map((block) => [blockKey(block), block]))).toEqual(expected.blocks);
  // What has been sent already does not come again.
  expect(await show(view)).toEqual({ blocks: [], error: null });

  if (homes.length === 0) return;
  const home = [countryId(homes[0]!)];
  const bordered = await show({ ...view, home });
  expect(bordered.error).toBeNull();
  const wanted = await previewBlocks(lattice, range, offlineServices(files), { home });
  expect(new Map(bordered.blocks.map((block) => [blockKey(block), block]))).toEqual(wanted.blocks);
  expect(bordered.blocks.some((block) => block.borders.length > 0)).toBe(true);
  // What the plan shows is available for choice.
  const choices = await countries({ lattice, corner, cols, rows });
  expect(choices).toContainEqual({ id: home[0], name: homes[0] });
});
