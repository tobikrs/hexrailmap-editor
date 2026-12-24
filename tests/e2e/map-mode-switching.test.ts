/** Switch settings of map mode, back and forth: preview and finished plan must always keep up. */
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { EdgeKey } from '../../src/core/hex.ts';
import type { Terrain } from '../../src/core/plan.ts';
import type { GenerateOptions } from '../../src/geo/generate/types.ts';
import type { MapSession } from '../../src/ui/map-session.svelte.ts';
import { region, startMapApp, unexpected, type MapApp } from './map-mode-helper.ts';
import { patient } from './helper.ts';

vi.setConfig({ testTimeout: patient(90_000) });

/** How long the page waits for plan and preview before it gives up. */
const LIMIT = patient(20_000);

/** In the page: a session without the user interface around it. */
interface Probe {
  session: MapSession;
  zoom(steps: number): void;
  /** Waits for plan and preview. `images`: block images drawn since last time. */
  settle(): Promise<{ ready: boolean; status: string; images: number; plan?: { terrain: readonly Terrain[]; rivers: EdgeKey[]; borders: EdgeKey[]; numbers: number } }>;
  frame(): Promise<void>;
}
interface ProbeWindow {
  probe: Probe;
  parts: Pick<typeof import('../../src/ui/map-session.svelte.ts'), 'MapSession'> & typeof import('../../src/ui/map-camera.ts');
}

let app: MapApp;
beforeAll(async () => {
  app = await startMapApp();
  // As a script of the page: the test run would rewrite an import in `evaluate`.
  await app.page.addScriptTag({
    type: 'module',
    content: `
      import { MapSession } from '/src/ui/map-session.svelte.ts';
      import { MapCamera, fitFrame, excerptOfFrame } from '/src/ui/map-camera.ts';
      window.parts = { MapSession, MapCamera, fitFrame, excerptOfFrame };`,
  });
  await app.page.waitForFunction(() => 'parts' in window);
});
afterAll(async () => {
  expect(unexpected(app)).toEqual([]);
  await app?.close();
});

beforeEach(async () => {
  await app.page.evaluate(({ place, limit }) => {
    const holder = window as unknown as ProbeWindow;
    const { MapSession, MapCamera, fitFrame, excerptOfFrame } = holder.parts;
    holder.probe?.session.stop();
    const [cols, rows] = [place.cols, place.rows];
    const screen = { width: 900, height: 640, dpr: 1 };
    const box = fitFrame(screen, { top: 60, right: 60, bottom: 60, left: 60 }, cols, rows);
    const context = new OffscreenCanvas(screen.width, screen.height).getContext('2d') as unknown as CanvasRenderingContext2D;
    const camera = new MapCamera({ cols, rows, box, start: excerptOfFrame(place), calm: true });
    const session = new MapSession(camera, cols, rows, true);
    session.resize(screen, box);
    let images = 0;
    const frame = () => new Promise<void>((resolve) => requestAnimationFrame((now) => (session.frame(now, context), resolve())));
    holder.probe = {
      session,
      frame,
      zoom: (steps) => camera.zoom(steps, null, performance.now()),
      async settle() {
        const began = performance.now();
        for (let i = 0; i < 3; i++) await frame();
        while (!(session.current && session.loaded) && performance.now() - began < limit) await frame();
        // The last block images are only created after the last block.
        for (let i = 0; i < 20; i++) await frame();
        const drawn = session.blockImages - images;
        images = session.blockImages;
        const plan = session.current?.plan;
        return {
          ready: plan !== undefined && session.loaded,
          status: session.status,
          images: drawn,
          ...(plan && {
            plan: {
              terrain: plan.terrain,
              rivers: [...plan.rivers].sort(),
              borders: [...plan.borders].sort(),
              numbers: plan.places.reduce((sum, place) => sum + place.numbers.length, 0),
            },
          }),
        };
      },
    };
  }, { place: region, limit: LIMIT });
});

const settle = () => app.page.evaluate(() => (window as unknown as ProbeWindow).probe.settle());
const zoom = (steps: number) => app.page.evaluate((steps) => (window as unknown as ProbeWindow).probe.zoom(steps), steps);

/** For each setting the switch back and forth, both carried out in the page. */
const CHANGES: [name: string, there: (session: MapSession) => void, back: (session: MapSession) => void][] = [
  ['Heimatland', (session) => (session.home = ['276']), (session) => (session.home = null)],
  ['Regler', (session) => session.change({ hillDensity: 2, riverDensity: 0.5 }), (session) => session.change({ hillDensity: 1, riverDensity: 1 })],
];

test.each(CHANGES)('%s on another zoom level and back: the first level comes again', async (_, there, back) => {
  const change = (apply: (session: MapSession) => void) =>
    app.page.evaluate(`(${apply.toString()})(window.probe.session)`);
  const first = await settle();
  expect(first).toMatchObject({ ready: true, status: 'ready' });
  await zoom(-1);
  expect(await settle()).toMatchObject({ ready: true });
  await change(there);
  expect(await settle()).toMatchObject({ ready: true });
  await change(back);
  expect(await settle()).toMatchObject({ ready: true });
  await zoom(1);
  const again = await settle();
  expect(again).toMatchObject({ ready: true, status: 'ready', plan: first.plan });
  expect(again.images).toBeGreaterThan(0);
});

test.each(CHANGES)('%s back and forth within one frame: the surroundings do not stay empty', async (_, there, back) => {
  const first = await settle();
  expect(first).toMatchObject({ ready: true });
  await app.page.evaluate(`{ const { session } = window.probe; (${there.toString()})(session); (${back.toString()})(session); }`);
  const again = await settle();
  expect(again).toMatchObject({ ready: true, status: 'ready', plan: first.plan });
  // Discarded images have to be created anew, at least one per visible block.
  expect(again.images).toBeGreaterThanOrEqual(20);
});

test.each(CHANGES)('%s: the old blocks stay until the new ones are there', async (_, there) => {
  expect(await settle()).toMatchObject({ ready: true });
  const uncovered = await app.page.evaluate(`(async () => {
    const { session, frame } = window.probe;
    (${there.toString()})(session);
    let bare = 0;
    const began = performance.now();
    do {
      await frame();
      if (!session.covered) bare++;
    } while (!(session.current && session.loaded) && performance.now() - began < ${LIMIT});
    return bare;
  })()`);
  expect(uncovered).toBe(0);
});

test('sliders affect plan and preview, the other settings only the plan', async () => {
  const change = (options: Partial<GenerateOptions>) =>
    app.page.evaluate((options) => (window as unknown as ProbeWindow).probe.session.change(options), options);
  const first = await settle();
  await change({ riverDensity: 0 });
  const dry = await settle();
  expect(dry).toMatchObject({ ready: true, plan: { rivers: [], terrain: first.plan!.terrain } });
  expect(first.plan!.rivers.length).toBeGreaterThan(50);
  expect(dry.images).toBeGreaterThanOrEqual(20);

  await change({ numbers: 6, dots: false, specials: false });
  const few = await settle();
  expect(few).toMatchObject({ ready: true, images: 0, plan: { rivers: [] } });
  expect(few.plan!.numbers).toBe(6);
  expect(dry.plan!.numbers).toBeGreaterThan(20);
  // The same value again computes nothing anew.
  const id = () => app.page.evaluate(() => (window as unknown as ProbeWindow).probe.session.current?.id);
  const before = await id();
  await change({ numbers: 6, home: [] });
  expect(await settle()).toMatchObject({ ready: true, images: 0 });
  expect(await id()).toBe(before);
});

test('rapid dragging does not pile up: 60 changes order a single plan, the last value applies', async () => {
  await settle();
  const ordered = await app.page.evaluate(async (limit) => {
    const { session, frame } = (window as unknown as ProbeWindow).probe;
    const from = session.current!.id;
    // A different value in every frame for one second.
    for (let i = 0; i < 60; i++) {
      session.change({ hillDensity: 0.5 + i / 40, riverDensity: 2 - i / 40 });
      await frame();
    }
    session.change({ hillDensity: 2, riverDensity: 0.5 });
    const began = performance.now();
    while (!session.current && performance.now() - began < limit) await frame();
    return (session.current?.id ?? Infinity) - from;
  }, LIMIT);
  // Plans are numbered. Every change discards the blocks before the plan for it is ordered: only the last
  // counts.
  expect(ordered).toBe(1);
  const last = await settle();
  expect(last).toMatchObject({ ready: true, status: 'ready' });
  // Computed once at rest, the same comes out.
  await app.page.evaluate(() => (window as unknown as ProbeWindow).probe.session.restart());
  expect((await settle()).plan).toEqual(last.plan);
});
