/** Print formats: choose one in the map mode or for an empty plan, then keep it through file and print. */
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { parsePlan } from '../../src/core/file.ts';
import { mapMode, startMapApp, unexpected, type MapApp } from './kartenmodus-helfer.ts';
import { fileMenu, savedPlan } from './map.ts';
import { patient } from './helper.ts';

vi.setConfig({ testTimeout: patient(150_000) });

let app: MapApp;
const { mode, shown, ready, moved, closed } = mapMode(() => app);

beforeAll(async () => {
  app = await startMapApp();
});
afterAll(async () => {
  expect(unexpected(app)).toEqual([]);
  await app?.close();
});

const radio = (name: string) => app.page.getByRole('radio', { name, exact: true });
const frame = () => mode().getAttribute('data-frame');
const note = () => app.page.getByTestId('formathinweis').innerText();

async function download(button: string): Promise<string> {
  const [file] = await Promise.all([
    app.page.waitForEvent('download', { timeout: patient(60_000) }),
    app.page.getByRole('button', { name: button }).click(),
  ]);
  return file.path();
}

test('A2: choose, apply, save, open again and print', async () => {
  const { page } = app;
  await page.getByRole('button', { name: /^Plan aus echter Landschaft/ }).click();
  await ready();
  await page.getByLabel('Ort suchen').fill('Ostfriesland');
  await page.keyboard.press('Enter');
  const start = await shown();
  await page.getByRole('button', { name: /Ostfriesland/ }).click();
  await moved(start.key);
  expect(await radio('A3').isChecked()).toBe(true);
  expect(await radio('Quer').isChecked()).toBe(true);
  expect(await page.getByLabel('Spalten').count()).toBe(0);

  const before = await shown();
  const box = await frame();
  await radio('A2').check();
  expect(await note()).toBe('46 × 34 Felder zu 12 mm. Für die Druckerei, zur Probe auf 3 Blatt A3.');
  await expect.poll(frame, { timeout: patient(30_000) }).not.toBe(box);
  await expect.poll(async () => (await shown()).key, { timeout: patient(30_000) }).not.toBe(before.key);
  await ready();
  // Middle and zoom step stay.
  const after = await shown();
  expect(after.lattice).toBe(before.lattice);
  expect(after.geo.lat).toBeCloseTo(before.geo.lat, 0);
  expect(after.geo.lon).toBeCloseTo(before.geo.lon, 0);
  await app.screenshot('formate-a2-kartenmodus');

  await page.getByRole('button', { name: 'Neuen Plan anlegen' }).click({ timeout: patient(60_000) });
  await closed();
  const plan = await savedPlan(page);
  expect([plan.cols, plan.rows]).toEqual([46, 34]);

  const saved = await download('Speichern');
  await fileMenu(page, 'Neuer leerer Plan');
  await page.getByRole('button', { name: 'Plan anlegen' }).click();
  await page.getByTestId('datei').setInputFiles({
    name: 'a2.dampfross.json',
    mimeType: 'application/json',
    buffer: await readFile(saved),
  });
  await expect.poll(async () => parsePlan(await readFile(await download('Speichern'), 'utf8')).cols, { timeout: patient(30_000) }).toBe(46);

  await page.keyboard.press('Control+p');
  await page.getByRole('heading', { name: 'Drucken und exportieren' }).waitFor({ timeout: patient(30_000) });
  expect(await radio('A2, ein Bogen Originalgröße: Feld 12 mm').isChecked()).toBe(true);
  expect(await page.getByTestId('druckseite').count()).toBe(1);
  // The dialog fades in.
  await page.waitForTimeout(600);
  await app.screenshot('formate-a2-druck');
  const pdf = await download('PDF speichern');
  const size = /Page size:\s+([\d.]+) x ([\d.]+)/.exec(execFileSync('pdfinfo', [pdf], { encoding: 'utf8' }))!;
  // The print shop file carries the bleed of 3 mm on every side.
  expect([Number(size[1]), Number(size[2])].map((pt) => Math.round((pt / 72) * 25.4))).toEqual([600, 426]);
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
});

test('an empty plan takes the formats too, and the command search offers each of them', async () => {
  const { page } = app;
  await fileMenu(page, 'Neuer leerer Plan');
  await radio('A1').check();
  await radio('Hoch').check();
  expect(await note()).toBe('46 × 75 Felder zu 12 mm. Für die Druckerei, zur Probe auf 6 Blatt A3.');
  await radio('Eigene').check();
  expect(await page.getByLabel('Spalten').inputValue()).toBe('46');
  await page.getByLabel('Spalten').fill('20');
  await page.getByLabel('Zeilen').fill('10');
  expect(await note()).toMatch(/^Gedruckt auf \d × A3 oder \d × A4\.$/);
  await radio('A3').check();
  expect(await page.getByLabel('Spalten').count()).toBe(0);
  await page.getByRole('button', { name: 'Plan anlegen' }).click();
  const plan = await savedPlan(page);
  expect([plan.cols, plan.rows]).toEqual([32, 24]);
});

async function search(name: string): Promise<void> {
  const { page } = app;
  const from = await shown();
  await page.getByLabel('Ort suchen').fill(name);
  await page.getByLabel('Ort suchen').press('Enter');
  await page.getByRole('button', { name: new RegExp(`^${name}`) }).click({ timeout: patient(30_000) });
  await moved(from.key);
}

test('a searched area offers the turned format and never switches by itself', async () => {
  const { page } = app;
  await page.getByRole('button', { name: /^(Echte Landschaft|Ausschnitt ändern)$/ }).click({ timeout: patient(30_000) });
  await ready();
  const offer = page.getByTestId('formatvorschlag');
  await search('Hochkant');
  await offer.getByText('Hochkant ist höher als breit.').waitFor();
  expect(await radio('Quer').isChecked()).toBe(true);
  const wide = await shown();

  await offer.getByRole('button', { name: 'Hochformat nehmen' }).click();
  await expect.poll(async () => (await shown()).key, { timeout: patient(30_000) }).not.toBe(wide.key);
  await ready();
  expect(await radio('Hoch').isChecked()).toBe(true);
  expect(await offer.count()).toBe(0);
  // Fitted again: the upright frame shows the area larger than the wide one did.
  expect((await shown()).geo.metersPerField).toBeLessThan(wide.geo.metersPerField);
  await app.screenshot('formate-hochformat-nach-vorschlag');

  await page.getByRole('button', { name: /^(Neuen Plan anlegen|Ausschnitt übernehmen)$/ }).click({ timeout: patient(60_000) });
  await closed();
  const plan = await savedPlan(page);
  expect([plan.cols, plan.rows]).toEqual([22, 34]);

  await page.getByRole('button', { name: 'Ausschnitt ändern' }).click({ timeout: patient(30_000) });
  await ready();
  // Same spot as before, so the excerpt may stay as it is.
  await page.getByLabel('Ort suchen').fill('Ostfriesland');
  await page.getByLabel('Ort suchen').press('Enter');
  await page.getByRole('button', { name: /^Ostfriesland/ }).click({ timeout: patient(30_000) });
  await offer.getByRole('button', { name: 'Querformat nehmen' }).waitFor();
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await closed();
});
