import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { patient, startApp, type App } from './helper.ts';
import { FIXTURE, showPlaces } from './map.ts';

let app: App;
beforeAll(async () => {
  app = await startApp({ width: 1440, height: 900 });
  await app.page.getByTestId('datei').setInputFiles(FIXTURE);
  await showPlaces(app.page);
  await app.page.getByText('36 von 36 Nummern vergeben').waitFor();
  await app.page.keyboard.press('Control+p');
  await app.page.getByRole('heading', { name: 'Drucken und exportieren' }).waitFor();
});
afterAll(async () => {
  expect(app.errors).toEqual([]);
  await app?.close();
});

async function save(button: string): Promise<{ name: string; path: string }> {
  const { page } = app;
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: patient(20_000) }),
    page.getByRole('button', { name: button }).click(),
  ]);
  return { name: download.suggestedFilename(), path: await download.path() };
}

test('preview and PDF for A3 and A4', async () => {
  const { page } = app;
  const pages = page.getByTestId('druckseite');
  expect(await pages.count()).toBe(1);
  await app.screenshot('druck-a3');
  const a3 = await save('PDF speichern');
  expect(a3.name).toBe('Nordmark und Harzvorland.pdf');
  expect(execFileSync('pdfinfo', [a3.path], { encoding: 'utf8' })).toMatch(/Pages:\s+1\n[^]*\(A3\)/);

  await page.getByRole('radio', { name: 'A4 3 Blätter' }).check();
  await page.getByRole('checkbox', { name: 'Tintensparend' }).check();
  expect(await pages.count()).toBe(3);
  await app.screenshot('druck-a4');
  const a4 = await save('PDF speichern');
  expect(execFileSync('pdfinfo', [a4.path], { encoding: 'utf8' })).toMatch(/Pages:\s+3\n[^]*\(A4\)/);
});

test('supplement sheet as an additional A4 page', async () => {
  const { page } = app;
  await page.getByRole('checkbox', { name: 'Mit Beiblatt' }).check();
  expect(await page.getByTestId('druckseite').count()).toBe(4);
  await app.screenshot('druck-beiblatt');
  const pdf = await save('PDF speichern');
  expect(execFileSync('pdfinfo', [pdf.path], { encoding: 'utf8' })).toMatch(/Pages:\s+4\n/);
  const text = execFileSync('pdftotext', ['-f', '4', '-l', '4', pdf.path, '-'], { encoding: 'utf8' });
  expect(text).toContain('Orte nach Würfelnummern');
  await page.getByRole('checkbox', { name: 'Mit Beiblatt' }).uncheck();
});

test('PNG at 300 dpi and SVG in millimetres', async () => {
  const png = await readFile((await save('PNG')).path);
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  // 391.6 mm map and 2 × 5 mm margin at 300 dpi.
  expect(png.readUInt32BE(16)).toBe(Math.round((401.6 / 25.4) * 300));
  const svg = await readFile((await save('SVG')).path, 'utf8');
  expect(svg).toMatch(/^<svg [^>]*width="401\.6mm"/);
  expect(svg).toContain('@font-face');
});
