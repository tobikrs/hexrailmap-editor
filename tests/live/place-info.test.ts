/** The place info against the real Wikipedia, Wikidata and Commons, needs network: `npm run test:live`. */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { parsePlan } from '../../src/core/file.ts';
import { fieldCenter, parseField } from '../../src/core/hex.ts';
import { startApp, WIKIMEDIA, type App } from '../e2e/helper.ts';
import { fileMenu, toScreen } from '../e2e/map.ts';

let app: App;
beforeAll(async () => {
  app = await startApp({ width: 1440, height: 900 });
  // The helper keeps browser tests away from Wikimedia; here the real services are meant.
  await app.page.context().unroute(WIKIMEDIA);
});
afterAll(async () => {
  await app?.close();
});

test('a town of an example shows its article with a photo and its credits', async () => {
  const { page } = app;
  const plan = parsePlan(readFileSync(new URL('../../beispiele/schweiz.dampfross.json', import.meta.url), 'utf8'));
  await fileMenu(page, 'Beispiel öffnen');
  await page.locator('dialog').getByRole('button', { name: 'Schweiz' }).click();
  await page.getByText('Beispiel „Schweiz“ geöffnet.').waitFor();
  await page.keyboard.press('v');
  await page.keyboard.press('+');
  await page.keyboard.press('+');

  const { col, row } = parseField(plan.places.find((p) => p.name === 'Luzern')!.field);
  const at = await toScreen(page, fieldCenter(col, row));
  await page.mouse.move(at.x - 20, at.y);
  await page.mouse.move(at.x, at.y);
  const card = page.getByRole('group', { name: 'Ortsinfo' });
  await card.waitFor({ timeout: 30_000 });
  expect(await card.innerText()).toMatch(/Luzern ist .*Stadt[\s\S]*Weiterlesen auf Wikipedia[\s\S]*Foto: [\s\S]*Text: Wikipedia/);
  // The photo loads without cookies, so the image service has to allow it.
  await expect
    .poll(() => card.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth), { timeout: 20_000 })
    .toBeGreaterThan(0);
  await app.screenshot('live-ortsinfo-karte');

  await page.mouse.click(at.x, at.y);
  const panel = page.getByRole('complementary', { name: 'Eigenschaften' });
  await panel.getByTestId('ortsinfo').getByText(/Luzern ist/).waitFor({ timeout: 20_000 });
  await panel.locator('img').evaluate((image: HTMLImageElement) => image.decode());
  // The properties fade in.
  await page.waitForTimeout(800);
  await app.screenshot('live-ortsinfo-seitenspalte');
  expect(app.errors).toEqual([]);
});
