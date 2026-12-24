/** “Über, Quellen, Datenschutz” (about): every way to it, without and with the settings of an operator. */
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import type { Locator } from 'playwright-core';
import { firstVisit, patient, startApp, type App } from './helper.ts';
import { mockServices, unexpected } from './map-mode-helper.ts';

vi.setConfig({ testTimeout: patient(90_000), hookTimeout: patient(90_000) });

const SETTINGS = ['VITE_CONTACT_NAME', 'VITE_CONTACT_EMAIL', 'VITE_IMPRINT_ADDRESS'] as const;

/** An app whose build sees these settings and no others; all details are invented. */
async function startWith(values: Partial<Record<(typeof SETTINGS)[number], string>>): Promise<App> {
  for (const name of SETTINGS) process.env[name] = values[name] ?? '';
  const app = await startApp({ width: 1280, height: 720 });
  await mockServices(app);
  await firstVisit(app);
  await app.page.goto(app.url);
  return app;
}

let app: App;
beforeAll(async () => {
  app = await startWith({});
});
afterAll(async () => {
  expect(unexpected(app)).toEqual([]);
  await app?.close();
});

const about = (on: App): Locator => on.page.getByRole('dialog', { name: 'Über, Quellen, Datenschutz' });
const gone = (on: App) => on.page.getByTestId('ueber').waitFor({ state: 'detached' });

/** For the pictures: once the dialog has arrived. */
const arrived = (dialog: Locator) =>
  dialog.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));

/** Escape closes it, once the focus is inside. */
async function leave(on: App): Promise<void> {
  await on.page.locator('[data-testid=ueber]:focus').waitFor();
  await on.page.keyboard.press('Escape');
  await gone(on);
}

test('from the start view, without contact and without any imprint', async () => {
  const { page } = app;
  await page.getByText('für Dampfross / Railway Rivals, kein offizielles Produkt').waitFor();
  await page.getByRole('button', { name: 'Über, Quellen, Datenschutz' }).click();
  const dialog = about(app);
  await dialog.getByText('Folgt in Kürze.').waitFor();
  const text = await dialog.innerText();
  for (const word of ['GitHub Pages', 'OpenFreeMap', 'Amazon S3', 'USA', 'Photon', 'keine Speicherdauer', 'ODbL', 'Natural Earth', 'ETOPO1', 'INEGI', 'KI-Unterstützung']) {
    expect(text).toContain(word);
  }
  expect(text).not.toContain('Impressum');
  expect(await dialog.locator('a[href="https://www.openstreetmap.org/copyright"]').count()).toBe(1);
  await arrived(dialog);
  await app.screenshot('ueber-ohne-impressum');

  const licenses = dialog.getByTestId('lizenzen');
  await licenses.locator('summary', { hasText: /^maplibre-gl / }).waitFor({ timeout: patient(10_000) });
  await licenses.locator('summary', { hasText: 'HexRailMap Editor' }).click();
  await licenses.getByText('GNU AFFERO GENERAL PUBLIC LICENSE').waitFor();
  await licenses.scrollIntoViewIfNeeded();
  await app.screenshot('ueber-lizenzen');

  await page.setViewportSize({ width: 390, height: 780 });
  await dialog.getByRole('heading', { name: 'Datenschutz', exact: true }).scrollIntoViewIfNeeded();
  await app.screenshot('ueber-ohne-impressum-schmal');
  // Nothing sticks out sideways.
  expect(await dialog.locator('.body').evaluate((body) => body.scrollWidth - body.clientWidth)).toBe(0);
  await page.setViewportSize({ width: 1280, height: 720 });
  await dialog.getByRole('button', { name: 'Schließen' }).click();
  await gone(app);
  await page.setViewportSize({ width: 390, height: 780 });
  await app.screenshot('start-schmal');
  await page.setViewportSize({ width: 1280, height: 720 });
});

test('from help, on top of it', async () => {
  const { page } = app;
  await page.getByRole('button', { name: 'Tastenkürzel' }).click();
  const help = page.getByRole('dialog', { name: 'Tastenkürzel' });
  await help.getByText('HexRailMap Editor').waitFor();
  await help.locator('button:focus').waitFor();
  await arrived(help);
  await app.screenshot('hilfe-ueber');
  await help.getByRole('button', { name: 'Über, Quellen, Datenschutz' }).click();
  await about(app).waitFor();
  await leave(app);
  // Help is still there.
  await help.getByRole('button', { name: 'Schließen' }).click();
  await page.locator('dialog').waitFor({ state: 'detached' });
});

test('from map mode, which stays as it was', async () => {
  const { page } = app;
  await page.getByRole('button', { name: /^Plan aus echter Landschaft/ }).click();
  const mode = page.getByTestId('kartenmodus');
  await page.locator('[data-testid=kartenmodus][data-state=ready]').waitFor({ timeout: patient(30_000) });
  const corner = await mode.getAttribute('data-corner');
  await page.getByRole('button', { name: 'Über, Datenschutz' }).click();
  await about(app).waitFor();
  await arrived(about(app));
  await app.screenshot('ueber-kartenmodus');
  await page.locator('[data-testid=ueber]:focus').waitFor();
  // The keys belong to the page on top, the map does not move.
  await page.keyboard.press('ArrowRight');
  await leave(app);
  expect(await mode.getAttribute('data-corner')).toBe(corner);
});

test('by its address', async () => {
  const { page } = app;
  await page.goto(`${app.url}?seite=ueber`);
  await about(app).waitFor();
  await leave(app);
});

test('with invented settings there are contact and imprint', async () => {
  const own = await startWith({
    VITE_CONTACT_NAME: 'Erika Beispiel',
    VITE_CONTACT_EMAIL: 'post@example.org',
    VITE_IMPRINT_ADDRESS: 'Musterweg 1\n12345 Beispielstadt',
  });
  try {
    await own.page.goto(`${own.url}?seite=ueber`);
    const dialog = about(own);
    await dialog.getByRole('heading', { name: 'Impressum' }).waitFor();
    const imprint = await dialog.getByRole('region', { name: 'Impressum' }).innerText();
    for (const line of ['Erika Beispiel', 'Musterweg 1', '12345 Beispielstadt', 'post@example.org']) {
      expect(imprint).toContain(line);
    }
    expect(await dialog.getByText('Folgt in Kürze.').count()).toBe(0);
    await arrived(dialog);
    await own.screenshot('ueber-mit-impressum');
    await own.page.setViewportSize({ width: 390, height: 780 });
    await own.screenshot('ueber-mit-impressum-schmal');
    expect(unexpected(own)).toEqual([]);
  } finally {
    await own.close();
    for (const name of SETTINGS) delete process.env[name];
  }
});
