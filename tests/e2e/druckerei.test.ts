/** The print dialog with its print shop group: bleed, preview and the file for the print shop. */
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { patient, startApp, type App } from './helper.ts';
import { fileMenu, FIXTURE, showPlaces } from './map.ts';

let app: App;
beforeAll(async () => {
  app = await startApp({ width: 1440, height: 900 });
  await app.page.getByTestId('datei').setInputFiles(FIXTURE);
  await showPlaces(app.page);
  await app.page.getByText('36 von 36 Nummern vergeben').waitFor({ timeout: patient(30_000) });
});
afterAll(async () => {
  expect(app.errors).toEqual([]);
  await app?.close();
});

async function openDialog(timeout = patient(30_000)): Promise<void> {
  await app.page.keyboard.press('Control+p');
  await app.page.getByRole('heading', { name: 'Drucken und exportieren' }).waitFor({ timeout });
}
async function closeDialog(): Promise<void> {
  await app.page.keyboard.press('Escape');
  // Not `getByRole`: a closed dialog has no role any more, but the app ignores shortcuts until it is gone.
  await app.page.locator('dialog').waitFor({ state: 'detached' });
}
const group = (name: string) => app.page.getByRole('group', { name, exact: true });
const bleed = () => app.page.getByLabel('Beschnitt je Seite');

async function save(button: string): Promise<{ name: string; path: string }> {
  const [download] = await Promise.all([
    app.page.waitForEvent('download', { timeout: patient(30_000) }),
    app.page.getByRole('button', { name: button }).click(),
  ]);
  return { name: download.suggestedFilename(), path: await download.path() };
}

/** Sizes of the boxes of the first page in millimetres. */
function box(path: string, name: 'Media' | 'Trim'): number[] {
  const info = execFileSync('pdfinfo', ['-box', path], { encoding: 'utf8' });
  const [x1, y1, x2, y2] = new RegExp(`${name}Box:\\s+([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)`)
    .exec(info)!
    .slice(1)
    .map(Number);
  return [x2! - x1!, y2! - y1!].map((points) => Math.round((points / 72) * 25.4));
}

test('an A3 plan starts at home and offers the print shop with its 10 mm hint', async () => {
  const { page } = app;
  await openDialog();
  for (const name of ['Für die Druckerei', 'Selbst drucken', 'Extras']) expect(await group(name).count()).toBe(1);
  expect(await group('Selbst drucken').getByRole('radio', { name: /^A3 / }).isChecked()).toBe(true);
  expect(await bleed().count()).toBe(0);
  // Focus starts on the chosen paper, not on the first one of the list.
  expect(await group('Selbst drucken').getByRole('radio', { name: /^A3 / }).evaluate((e) => e === document.activeElement)).toBe(true);

  await group('Für die Druckerei').getByRole('radio', { name: /^A3, ein Bogen/ }).check();
  expect(await bleed().inputValue()).toBe('3');
  await page.getByText('Die Datei misst 426 × 303 mm.').waitFor();
  await page.getByText('manche Druckereien verlangen 15 mm').waitFor();
  await page.getByText('Farben in CMYK, Schriften eingebettet, ohne Schnittmarken.').waitFor();
  await page.getByText('A3 quer, 420 × 297 mm. Gestrichelt: Schnittkante').waitFor();
  expect(await page.getByTestId('schnittkante').count()).toBe(1);

  const file = await save('PDF speichern');
  expect(file.name).toBe('Nordmark und Harzvorland Druckerei A3.pdf');
  expect(box(file.path, 'Media')).toEqual([426, 303]);
  expect(box(file.path, 'Trim')).toEqual([420, 297]);
});

test('the bleed can be set from 0 to 20 mm', async () => {
  const { page } = app;
  await bleed().fill('10');
  await page.getByText('Die Datei misst 440 × 317 mm.').waitFor();
  expect(box((await save('PDF speichern')).path, 'Media')).toEqual([440, 317]);

  await bleed().fill('0');
  await page.getByText('Die Datei misst 420 × 297 mm.').waitFor();
  expect(box((await save('PDF speichern')).path, 'Media')).toEqual([420, 297]);

  await bleed().fill('45');
  await bleed().press('Tab');
  expect(await bleed().inputValue()).toBe('20');
  await bleed().fill('');
  await bleed().press('Tab');
  expect(await bleed().inputValue()).toBe('3');
  await closeDialog();
});

test('the supplement is a file of its own for the print shop, and the last page at home', async () => {
  const { page } = app;
  await openDialog();
  const extra = page.getByRole('button', { name: 'Beiblatt speichern' });
  await page.getByRole('checkbox', { name: 'Mit Beiblatt' }).check();
  expect(await extra.count()).toBe(0);
  const home = await save('PDF speichern');
  expect(execFileSync('pdfinfo', [home.path], { encoding: 'utf8' })).toMatch(/Pages:\s+2\n/);

  await group('Für die Druckerei').getByRole('radio', { name: /^A3, ein Bogen/ }).check();
  expect(await page.getByTestId('druckseite').count()).toBe(2);
  const map = await save('PDF speichern');
  expect(map.name).toBe('Nordmark und Harzvorland Druckerei A3.pdf');
  expect(execFileSync('pdfinfo', [map.path], { encoding: 'utf8' })).toMatch(/Pages:\s+1\n/);
  const sheet = await save('Beiblatt speichern');
  expect(sheet.name).toBe('Nordmark und Harzvorland Druckerei Beiblatt.pdf');
  expect(box(sheet.path, 'Media')).toEqual([216, 303]);
  expect(box(sheet.path, 'Trim')).toEqual([210, 297]);
  expect(execFileSync('pdftotext', [sheet.path, '-'], { encoding: 'utf8' })).toContain('Orte nach Würfelnummern');
  await closeDialog();
});

test('a plan bigger than A1 gets one sentence instead of a sheet', async () => {
  const { page } = app;
  await fileMenu(page, 'Neuer leerer Plan');
  await page.getByRole('radio', { name: 'Eigene', exact: true }).check();
  await page.getByLabel('Spalten').fill('120');
  await page.getByLabel('Zeilen').fill('80');
  await page.getByRole('button', { name: 'Plan anlegen' }).click();
  // The preview of 16 sheets of such a plan alone takes some ten seconds.
  await openDialog(patient(90_000));
  await group('Für die Druckerei')
    .getByText('Der Plan ist größer als A1 und passt deshalb auf keinen Bogen.')
    .waitFor({ timeout: patient(30_000) });
  expect(await group('Für die Druckerei').getByRole('radio').count()).toBe(0);
  expect(await group('Selbst drucken').getByRole('radio', { name: /^A3 / }).isChecked()).toBe(true);
  await closeDialog();
}, patient(150_000));
