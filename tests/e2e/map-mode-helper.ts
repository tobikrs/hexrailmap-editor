/** Shared by the browser tests of map mode. All map services and the search are replaced. */
import { expect } from 'vitest';
import type { Route } from 'playwright-core';
import { cacheName, readBundle } from '../../scripts/node-services.ts';
import { REGIONS } from '../../scripts/referenzgegenden.ts';
import type { GeoReference } from '../../src/core/plan.ts';
import { EARTH_CIRCUMFERENCE, parallelLength } from '../../src/geo/mercator.ts';
import { firstVisit, patient, startApp, type App } from './helper.ts';

/** Tiles are stored for this region; the search finds it as “Ostfriesland”. */
export const region = REGIONS.find((r) => r.id === 'nordsee')!;

export interface MapApp extends App {
  /** Services whose address matches fail; `null`: all answer. */
  down(pattern: RegExp | null): void;
}

/** Opens the app as on the first visit. */
export async function startMapApp(): Promise<MapApp> {
  const app = await startApp({ width: 1280, height: 800 });
  const down = await mockServices(app);
  await firstVisit(app);
  await app.page.goto(app.url);
  return { ...app, down };
}

/** Answers map services and search from stored data; returns `MapApp.down`. */
export async function mockServices(app: App): Promise<MapApp['down']> {
  const files = await readBundle(new URL('../fixtures/nordsee.kacheln.gz', import.meta.url).pathname);
  const anyHeight = [...files].find(([name]) => name.endsWith('.png'))![1];
  let down: RegExp | null = null;

  await app.page.route(/openfreemap|amazonaws|photon/, async (route: Route) => {
    const url = route.request().url();
    if (down?.test(url)) return route.abort('internetdisconnected');
    const headers = { 'access-control-allow-origin': '*' };
    if (url.includes('photon')) {
      const { lat, lon } = region;
      // Extent such that the frame with surroundings shows roughly the reference region.
      const width = ((region.metersPerField * 32.5) / 1.15 / parallelLength(lat)) * 360;
      const height = (1000 / EARTH_CIRCUMFERENCE) * 360;
      let extent = [lon - width / 2, lat + height / 2, lon + width / 2, lat - height / 2];
      // “Hochkant” finds the same spot with an upright extent.
      const upright = url.includes('Hochkant');
      if (upright) extent = [lon - 0.5, lat + 0.9, lon + 0.5, lat - 0.9];
      const features = url.includes('Nirgendwo')
        ? []
        : [{ geometry: { coordinates: [lon, lat] }, properties: { name: upright ? 'Hochkant' : 'Ostfriesland', country: 'Deutschland', extent } }];
      return route.fulfill({ json: { features }, headers });
    }
    const bytes = files.get(cacheName(url));
    if (url.endsWith('.png')) {
      return route.fulfill({ body: Buffer.from(bytes ?? anyHeight), contentType: 'image/png', headers });
    }
    const contentType = url.endsWith('/planet') ? 'application/json' : 'application/x-protobuf';
    return route.fulfill({ body: Buffer.from(bytes ?? []), contentType, headers });
  });
  return (pattern) => void (down = pattern);
}

/** Failed services are in the console, otherwise there must be nothing. */
export const unexpected = (app: App): string[] => app.errors.filter((e) => !/Failed to load resource/.test(e));

export function mapMode(app: () => MapApp) {
  const mode = () => app().page.getByTestId('kartenmodus');
  const surface = () => app().page.getByTestId('flaeche');

  /** Excerpt under the frame, as map mode reports it. */
  async function shown() {
    const data = await mode().evaluate((dialog) => ({ ...(dialog as HTMLElement).dataset }));
    const [col, row] = data.corner!.split(',').map(Number);
    return {
      key: `${data.lattice}:${data.corner}`,
      lattice: Number(data.lattice),
      col: col!,
      row: row!,
      geo: { lat: Number(data.lat), lon: Number(data.lon), metersPerField: Number(data.meters) },
    };
  }

  /** Waits until the plan for the shown excerpt is finished. */
  const ready = () => app().page.locator('[data-testid=kartenmodus][data-state=ready]').waitFor({ timeout: patient(30_000) });

  return {
    mode,
    surface,
    shown,
    ready,
    /** Waits until the excerpt has changed and the new plan is finished. */
    async moved(from: string): Promise<Awaited<ReturnType<typeof shown>>> {
      await expect.poll(async () => (await shown()).key, { timeout: patient(5000) }).not.toBe(from);
      await ready();
      return shown();
    },
    async open(): Promise<void> {
      // On a busy machine the button only stands still late.
      await app().page.getByRole('button', { name: /^(Echte Landschaft|Ausschnitt ändern)$/ }).click({ timeout: patient(30_000) });
      await mode().waitFor();
      await ready();
    },
    /** It is closed after “Übernehmen” (apply) too only once the plan was finished. */
    closed: () => mode().waitFor({ state: 'detached', timeout: patient(30_000) }),
  };
}

export function expectSamePlace(got: GeoReference, wanted: GeoReference): void {
  expect(got.lat).toBeCloseTo(wanted.lat, 9);
  expect(got.lon).toBeCloseTo(wanted.lon, 9);
  expect(got.metersPerField / wanted.metersPerField).toBeCloseTo(1, 9);
}
