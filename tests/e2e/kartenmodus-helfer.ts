/** Gemeinsames der Browsertests zum Kartenmodus. Alle Kartendienste und die Suche sind ersetzt. */
import { expect } from 'vitest';
import type { Route } from 'playwright-core';
import { cacheName, readBundle } from '../../scripts/node-services.ts';
import { REGIONS } from '../../scripts/referenzgegenden.ts';
import type { GeoReference } from '../../src/core/plan.ts';
import { EARTH_CIRCUMFERENCE, parallelLength } from '../../src/geo/mercator.ts';
import { firstVisit, patient, startApp, type App } from './helper.ts';

/** Für diese Gegend sind Kacheln gespeichert; die Suche findet sie als „Ostfriesland“. */
export const region = REGIONS.find((r) => r.id === 'nordsee')!;

export interface MapApp extends App {
  /** Dienste, deren Adresse passt, fallen aus; `null`: alle antworten. */
  down(pattern: RegExp | null): void;
}

/** Öffnet die App wie beim ersten Besuch. */
export async function startMapApp(): Promise<MapApp> {
  const app = await startApp({ width: 1280, height: 800 });
  const down = await mockServices(app);
  await firstVisit(app);
  await app.page.goto(app.url);
  return { ...app, down };
}

/** Beantwortet Kartendienste und Suche aus gespeicherten Daten; gibt `MapApp.down` zurück. */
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
      // Ausdehnung so, dass der Rahmen mit Umland etwa die Referenzgegend zeigt.
      const width = ((region.metersPerField * 32.5) / 1.15 / parallelLength(lat)) * 360;
      const height = (1000 / EARTH_CIRCUMFERENCE) * 360;
      let extent = [lon - width / 2, lat + height / 2, lon + width / 2, lat - height / 2];
      // „Hochkant“ finds the same spot with an upright extent.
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

/** Ausgefallene Dienste stehen in der Konsole, sonst darf dort nichts stehen. */
export const unexpected = (app: App): string[] => app.errors.filter((e) => !/Failed to load resource/.test(e));

export function mapMode(app: () => MapApp) {
  const mode = () => app().page.getByTestId('kartenmodus');
  const surface = () => app().page.getByTestId('flaeche');

  /** Ausschnitt unter dem Rahmen, wie ihn der Kartenmodus meldet. */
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

  /** Wartet, bis der Plan zum gezeigten Ausschnitt fertig ist. */
  const ready = () => app().page.locator('[data-testid=kartenmodus][data-state=ready]').waitFor({ timeout: patient(30_000) });

  return {
    mode,
    surface,
    shown,
    ready,
    /** Wartet, bis sich der Ausschnitt geändert hat und der neue Plan fertig ist. */
    async moved(from: string): Promise<Awaited<ReturnType<typeof shown>>> {
      await expect.poll(async () => (await shown()).key, { timeout: patient(5000) }).not.toBe(from);
      await ready();
      return shown();
    },
    async open(): Promise<void> {
      // Auf einem ausgelasteten Rechner steht der Knopf erst spät still.
      await app().page.getByRole('button', { name: /^(Echte Landschaft|Ausschnitt ändern)$/ }).click({ timeout: patient(30_000) });
      await mode().waitFor();
      await ready();
    },
    /** Zu ist er auch nach „Übernehmen“ erst, wenn der Plan fertig war. */
    closed: () => mode().waitFor({ state: 'detached', timeout: patient(30_000) }),
  };
}

export function expectSamePlace(got: GeoReference, wanted: GeoReference): void {
  expect(got.lat).toBeCloseTo(wanted.lat, 9);
  expect(got.lon).toBeCloseTo(wanted.lon, 9);
  expect(got.metersPerField / wanted.metersPerField).toBeCloseTo(1, 9);
}
