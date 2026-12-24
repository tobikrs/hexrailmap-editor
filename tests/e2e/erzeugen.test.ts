/** Plan aus der echten Karte erzeugen. Alle Kartendienste sind durch gespeicherte Daten ersetzt. */
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { Route } from 'playwright-core';
import { cacheName, readBundle } from '../../scripts/node-services.ts';
import { REGIONS } from '../../scripts/referenzgegenden.ts';
import { EARTH_CIRCUMFERENCE, parallelLength } from '../../src/geo/mercator.ts';
import { startApp, type App } from './helper.ts';
import { clickField, savedPlan } from './map.ts';

const region = REGIONS.find((r) => r.id === 'nordsee')!;
let app: App;
let offline = false;
/** Hält Kachelanfragen zurück, bis der Test sie freigibt. */
let gate: Promise<void> | null = null;

beforeAll(async () => {
  app = await startApp({ width: 1440, height: 900 });
  const files = await readBundle(new URL('../fixtures/nordsee.kacheln.gz', import.meta.url).pathname);
  const anyHeight = [...files].find(([name]) => name.endsWith('.png'))![1];

  await app.page.route(/openfreemap|amazonaws|photon/, async (route: Route) => {
    if (offline) return route.abort('internetdisconnected');
    if (gate) await gate;
    const url = route.request().url();
    const headers = { 'access-control-allow-origin': '*' };
    if (url.includes('photon')) {
      // Ausdehnung so, dass der Rahmen mit Umland genau der Referenzgegend entspricht.
      const width = ((region.metersPerField * 32.5) / 1.15 / parallelLength(region.lat)) * 360;
      const height = (1000 / EARTH_CIRCUMFERENCE) * 360;
      const [lon, lat] = [region.lon, region.lat];
      const extent = [lon - width / 2, lat + height / 2, lon + width / 2, lat - height / 2];
      const features = url.includes('Nirgendwo')
        ? []
        : [
            {
              geometry: { coordinates: [lon, lat] },
              properties: { name: 'Ostfriesland', state: 'Niedersachsen', country: 'Deutschland', extent },
            },
          ];
      return route.fulfill({ json: { features }, headers });
    }
    const bytes = files.get(cacheName(url));
    if (url.endsWith('.png')) {
      return route.fulfill({ body: Buffer.from(bytes ?? anyHeight), contentType: 'image/png', headers });
    }
    const contentType = url.endsWith('/planet') ? 'application/json' : 'application/x-protobuf';
    return route.fulfill({ body: Buffer.from(bytes ?? []), contentType, headers });
  });
});
afterAll(async () => {
  expect(app.errors).toEqual([]);
  await app?.close();
});

test('Ort suchen, Plan erzeugen, Regler, übernehmen und nachbearbeiten', async () => {
  const { page } = app;
  // Der Dialog hat keinen Weg in der Oberfläche mehr, nur noch diese Adresse.
  await page.goto(`${app.url}?dialog=generieren`);
  await page.getByLabel('Ort suchen').fill('Nirgendwo');
  await page.getByRole('button', { name: 'Suchen', exact: true }).click();
  await page.getByText('Kein Ort gefunden.').waitFor();
  await page.getByLabel('Ort suchen').fill('Ostfriesland');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: /Ostfriesland/ }).click();
  await page.getByTestId('massstab').getByText('Ein Feld ist 6 km breit').waitFor();
  expect(await page.getByLabel('Titel', { exact: true }).inputValue()).toBe('Ostfriesland');
  await page.waitForTimeout(1500);
  await app.screenshot('erzeugen-ausschnitt');

  await page.getByRole('button', { name: 'Plan generieren' }).click();
  const summary = page.getByTestId('ergebnis');
  await summary.waitFor({ timeout: 20_000 });
  expect(await summary.innerText()).toMatch(/34 Orte mit 36 Nummern, 6 Sonderziele, \d Fähren/);
  await page.getByTestId('vorschau').waitFor();
  await app.screenshot('erzeugen-vorschau');

  // Regler wirken ohne neues Laden.
  // An der flachen Küste gibt es auch bei üblicher Menge keine Hügel.
  await summary.getByText(' 0 % Hügel').waitFor();
  await page.getByRole('slider', { name: 'Hügel' }).fill('0');
  await page.getByText('Hügel keine').waitFor();
  await page.getByRole('slider', { name: 'Hügel' }).fill('1');
  await page.getByRole('slider', { name: 'Ortsnummern' }).fill('12');
  await summary.getByText('mit 12 Nummern').waitFor();

  // Städte ohne Nummer sind eine Option, anfangs an.
  const dots = page.getByLabel('Weitere Städte als rote Punkte');
  expect(await dots.isChecked()).toBe(true);
  await dots.uncheck();

  await page.getByLabel('Ausland abgrenzen').check();
  await page.getByLabel('Niederlande').waitFor();
  await page.getByLabel('Deutschland').check();
  await page.waitForTimeout(700);

  await page.getByRole('button', { name: 'In den Editor übernehmen' }).click();
  await page.locator('dialog').waitFor({ state: 'detached' });
  const plan = await savedPlan(page);
  expect(plan.title).toBe('Ostfriesland');
  expect(plan.places.filter((p) => p.kind === 'town').flatMap((p) => p.numbers)).toHaveLength(12);
  expect(plan.places.filter((p) => p.kind === 'dot')).toEqual([]);
  expect(plan.borders.size).toBeGreaterThan(0);
  expect(plan.geo).toMatchObject({ metersPerField: expect.closeTo(6000, 0) });
  expect(plan.sources?.join()).toMatch(/OpenStreetMap.*Natural Earth/);

  // Danach ein ganz normaler Plan: malen, zurücknehmen, Erzeugen als ein Schritt zurücknehmen.
  await page.keyboard.press('b');
  await page.keyboard.press('2');
  await clickField(page, 2, 2);
  expect((await savedPlan(page)).terrain[2 * 32 + 2]).toBe('hill');
  await page.keyboard.press('Control+z');
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  expect((await savedPlan(page)).places).toHaveLength(0);
  await page.getByRole('button', { name: 'Wiederholen' }).click();
  expect((await savedPlan(page)).title).toBe('Ostfriesland');
});

test('echte Karte liegt deckungsgleich hinter dem Plan', async () => {
  const { page } = app;
  const slider = page.getByRole('slider', { name: 'Echte Karte' });
  await slider.fill('0.5');
  await page.locator('[data-testid=echte-karte] canvas').waitFor();
  await page.getByText('OpenMapTiles').first().waitFor();
  await page.waitForTimeout(1500);
  await app.screenshot('erzeugen-hintergrund');
  await page.getByRole('button', { name: 'Vergrößern' }).click();
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(700);
  await app.screenshot('erzeugen-hintergrund-zoom');
  await slider.fill('0');
  expect(await page.locator('[data-testid=echte-karte]').count()).toBe(0);
});

test('Abbruch und Netzfehler', async () => {
  const { page } = app;
  await page.goto(`${app.url}?dialog=generieren`);
  // Etwas verschoben, damit nicht alles schon zwischengespeichert ist.
  await page.getByLabel('Spalten').fill('60');
  let open = () => {};
  gate = new Promise((resolve) => (open = resolve));
  await page.getByRole('button', { name: 'Plan generieren' }).click();
  await page.getByRole('progressbar').waitFor();
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await page.getByRole('button', { name: 'Plan generieren' }).waitFor();
  // Auch späte Rückmeldungen abgebrochener Anfragen dürfen das Laden nicht wieder anzeigen.
  await page.waitForTimeout(300);
  expect(await page.getByRole('progressbar').count()).toBe(0);
  gate = null;
  open();

  offline = true;
  const before = app.errors.length;
  await page.getByRole('button', { name: 'Plan generieren' }).click();
  await page.getByRole('alert').getByText(/Internetverbindung/).waitFor();
  await page.getByLabel('Ort suchen').fill('Husum');
  await page.getByRole('button', { name: 'Suchen', exact: true }).click();
  await page.getByRole('alert').getByText(/Ortssuche antwortet nicht/).waitFor();
  offline = false;
  // Der Browser meldet jede gescheiterte Anfrage selbst; andere Fehler darf es nicht geben.
  const failed = app.errors.splice(before);
  expect(failed.filter((e) => !/ERR_INTERNET_DISCONNECTED/.test(e))).toEqual([]);
  await page.keyboard.press('Escape');
});
