/** Plan aus der echten Landschaft: was entsteht, die echte Karte dahinter, Abbruch beim Laden. */
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { inGame } from '../../src/core/plan.ts';
import { mapMode, startMapApp, type MapApp } from './kartenmodus-helfer.ts';
import { savedPlan } from './map.ts';
import { patient } from './helper.ts';

vi.setConfig({ testTimeout: patient(90_000) });

let app: MapApp;
const { mode, shown, ready, moved, closed } = mapMode(() => app);

beforeAll(async () => {
  app = await startMapApp();
});
afterAll(async () => {
  expect(app.errors).toEqual([]);
  await app?.close();
});

test('Ort suchen und übernehmen: Orte, Nummern und Sonderziele', async () => {
  const { page } = app;
  await page.getByRole('button', { name: /^Plan aus echter Landschaft/ }).click();
  await ready();
  const start = await shown();
  await page.getByLabel('Ort suchen').fill('Ostfriesland');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: /Ostfriesland/ }).click();
  await moved(start.key);
  await page.getByTestId('kartenstatus').getByText(/^Plan fertig: 34 Orte, 6 Sonderziele, \d Fähren?/).waitFor();
  await app.screenshot('erzeugen-ausschnitt');
  await page.getByRole('button', { name: 'Neuen Plan anlegen' }).click();
  await closed();

  const plan = await savedPlan(page);
  expect(plan.title).toBe('Ostfriesland');
  expect(plan.places.filter(inGame).filter((p) => p.kind === 'town').flatMap((p) => p.numbers)).toHaveLength(36);
  expect(plan.places.filter((p) => p.kind === 'special')).toHaveLength(6);
  // An der flachen Küste gibt es auch bei üblicher Menge keine Hügel.
  expect(plan.terrain).not.toContain('hill');
  expect(plan.sources!.join()).toContain('OpenStreetMap');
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

test('Abbrechen beim Laden: Der Plan bleibt, späte Antworten ändern nichts', async () => {
  const { page } = app;
  const plan = await savedPlan(page);
  // Kachelanfragen warten, bis der Test sie freigibt.
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  let asked = () => {};
  const firstRequest = new Promise<void>((resolve) => (asked = resolve));
  await page.route(/openfreemap|amazonaws/, async (route) => {
    asked();
    await gate;
    await route.fallback();
  });
  // Frisch geladen, damit nichts schon zwischengespeichert ist.
  await page.reload();
  await page.getByRole('button', { name: 'Ausschnitt ändern' }).click();
  await mode().waitFor();
  await firstRequest;
  expect(await mode().getAttribute('data-state')).toBe('loading');
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await closed();
  release();
  await page.waitForTimeout(300);
  expect(await mode().count()).toBe(0);
  expect(await savedPlan(page)).toEqual(plan);
});
