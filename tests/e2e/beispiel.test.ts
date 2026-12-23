import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { parsePlan } from '../../src/core/file.ts';
import { startApp, type App } from './helper.ts';
import { savedPlan } from './map.ts';

let app: App;
beforeAll(async () => {
  app = await startApp({ width: 1440, height: 900 });
});
afterAll(async () => {
  expect(app.errors).toEqual([]);
  await app?.close();
});

test.each([
  ['Deutschland', 'deutschland'],
  ['Nordseeküste', 'nordseekueste'],
  ['Schweiz', 'schweiz'],
])('Beispiel %s öffnet sich ohne Befunde', async (title, file) => {
  const { page } = app;
  const expected = readFileSync(new URL(`../../beispiele/${file}.dampfross.json`, import.meta.url), 'utf8');
  await page.getByRole('button', { name: 'Beispiel öffnen' }).click();
  await page.locator('dialog').getByRole('button', { name: title }).click();
  await page.getByText(`Beispiel „${title}“ geöffnet.`).waitFor();
  await page.getByTestId('pruefung').getByText('alles passt').waitFor();
  expect(await savedPlan(page)).toEqual(parsePlan(expected));
  await app.screenshot(`beispiel-${file}`);
});
