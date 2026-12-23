/** Einstellungen des Kartenmodus wechseln, hin und zurück: Vorschau und fertiger Plan müssen immer nachkommen. */
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { MapSession } from '../../src/ui/map-session.svelte.ts';
import { region, startMapApp, unexpected, type MapApp } from './kartenmodus-helfer.ts';

vi.setConfig({ testTimeout: 90_000 });

/** In der Seite: eine Sitzung ohne die Oberfläche darum. */
interface Probe {
  session: MapSession;
  zoom(steps: number): void;
  /** Wartet auf Plan und Vorschau. `images`: seit dem letzten Mal gezeichnete Blockbilder. */
  settle(): Promise<{ ready: boolean; status: string; images: number; plan: unknown }>;
}
interface ProbeWindow {
  probe: Probe;
  parts: Pick<typeof import('../../src/ui/map-session.svelte.ts'), 'MapSession'> & typeof import('../../src/ui/map-camera.ts');
}

let app: MapApp;
beforeAll(async () => {
  app = await startMapApp();
  // Als Skript der Seite: Einen Import in `evaluate` schriebe der Testlauf um.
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
  await app.page.evaluate((place) => {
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
      zoom: (steps) => camera.zoom(steps, null, performance.now()),
      async settle() {
        const began = performance.now();
        for (let i = 0; i < 3; i++) await frame();
        while (!(session.current && session.loaded) && performance.now() - began < 20_000) await frame();
        // Die letzten Blockbilder entstehen erst nach dem letzten Block.
        for (let i = 0; i < 20; i++) await frame();
        const drawn = session.blockImages - images;
        images = session.blockImages;
        const plan = session.current?.plan;
        return {
          ready: plan !== undefined && session.loaded,
          status: session.status,
          images: drawn,
          plan: plan && { terrain: plan.terrain, rivers: [...plan.rivers].sort(), borders: [...plan.borders].sort() },
        };
      },
    };
  }, region);
});

const settle = () => app.page.evaluate(() => (window as unknown as ProbeWindow).probe.settle());
const zoom = (steps: number) => app.page.evaluate((steps) => (window as unknown as ProbeWindow).probe.zoom(steps), steps);

/** Je Einstellung der Wechsel hin und zurück, beides in der Seite ausgeführt. */
const CHANGES: [name: string, there: (session: MapSession) => void, back: (session: MapSession) => void][] = [
  ['Heimatland', (session) => (session.home = ['276']), (session) => (session.home = null)],
];

test.each(CHANGES)('%s auf einer anderen Zoomstufe hin und zurück: Die erste Stufe kommt wieder', async (_, there, back) => {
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

test.each(CHANGES)('%s innerhalb eines Bildes hin und zurück: Die Umgebung bleibt nicht leer', async (_, there, back) => {
  const first = await settle();
  expect(first).toMatchObject({ ready: true });
  await app.page.evaluate(`{ const { session } = window.probe; (${there.toString()})(session); (${back.toString()})(session); }`);
  const again = await settle();
  expect(again).toMatchObject({ ready: true, status: 'ready', plan: first.plan });
  // Verworfene Bilder müssen neu entstehen, mindestens eines je sichtbarem Block.
  expect(again.images).toBeGreaterThanOrEqual(20);
});
