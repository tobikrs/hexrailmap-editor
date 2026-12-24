/**
 * Prüfung gegen die echten Kartendienste, braucht Netz: `npm run test:live`.
 * Sucht einen Ort, erzeugt den Plan und misst, ob die echte Karte beim Zoomen und Verschieben
 * deckungsgleich hinter dem Raster liegt.
 */
import { afterAll, beforeAll, expect, test } from 'vitest';
import { decodePng } from '../../scripts/node-services.ts';
import { fieldCenter, HEX_MM, type Point } from '../../src/core/hex.ts';
import type { Plan } from '../../src/core/plan.ts';
import { startApp, type App } from '../e2e/helper.ts';
import { savedPlan, toScreen } from '../e2e/map.ts';

let app: App;
let plan: Plan;
beforeAll(async () => {
  app = await startApp({ width: 1440, height: 900 });
});
afterAll(async () => {
  await app?.close();
});

test('Suche und Erzeugung mit echten Daten', async () => {
  const { page } = app;
  const mode = page.getByTestId('kartenmodus');
  const ready = page.locator('[data-testid=kartenmodus][data-state=ready]');
  await page.getByRole('button', { name: /^Plan aus echter Landschaft/ }).click();
  await ready.waitFor({ timeout: 30_000 });
  const start = await mode.getAttribute('data-lat');
  await page.getByLabel('Ort suchen').fill('Fehmarn');
  await page.keyboard.press('Enter');
  await page.getByRole('list', { name: 'Treffer' }).getByRole('button').first().click({ timeout: 15_000 });
  const begin = performance.now();
  // Erst gilt noch der Plan von vorher.
  await expect.poll(() => mode.getAttribute('data-lat'), { timeout: 15_000 }).not.toBe(start);
  await ready.waitFor({ timeout: 30_000 });
  const seconds = (performance.now() - begin) / 1000;
  console.log(`Erzeugt in ${seconds.toFixed(1)} s: ${await page.getByTestId('kartenstatus').innerText()}`);
  expect(seconds).toBeLessThan(15);
  await app.screenshot('live-vorschau');
  await page.getByRole('button', { name: 'Neuen Plan anlegen' }).click();
  await mode.waitFor({ state: 'detached', timeout: 30_000 });
  plan = await savedPlan(page);
  expect(plan.places.length).toBeGreaterThan(6);
  expect(app.errors).toEqual([]);
});

/** Anteil der Felder, deren Mitte (um `shift` mm versetzt) in der Karte dasselbe zeigt: Wasser oder Land. */
async function agreement(shift: Point): Promise<number> {
  const { page } = app;
  const box = (await page.getByTestId('echte-karte').boundingBox())!;
  const origin = await toScreen(page, shift);
  const unit = await toScreen(page, { x: shift.x + 1, y: shift.y });
  const scale = unit.x - origin.x;
  let same = 0;
  let seen = 0;
  for (let row = 0; row < plan.rows; row++) {
    for (let col = 0; col < plan.cols; col++) {
      const c = fieldCenter(col, row);
      const x = Math.round(origin.x + c.x * scale);
      const y = Math.round(origin.y + c.y * scale);
      // Bedienelemente liegen am Rand der Karte.
      if (x < box.x + 90 || x > box.x + box.width - 90) continue;
      if (y < box.y + 60 || y > box.y + box.height - 90) continue;
      const at = (y * picture.width + x) * 4;
      const [r, g, b] = [picture.data[at]!, picture.data[at + 1]!, picture.data[at + 2]!];
      const water = Math.abs(r - 0x8f) + Math.abs(g - 0xc1) + Math.abs(b - 0xdd) < 24;
      const field = plan.terrain[row * plan.cols + col]!;
      seen++;
      if (water === (field === 'sea' || field === 'lake')) same++;
    }
  }
  expect(seen).toBeGreaterThan(40);
  return same / seen;
}
let picture: { width: number; data: Uint8Array };

test('echte Karte bleibt beim Zoomen und Verschieben deckungsgleich', async () => {
  const { page } = app;
  await page.getByRole('slider', { name: 'Echte Karte' }).fill('1');
  const move: [string, () => Promise<void>][] = [
    ['Start', async () => {}],
    ['vergrößert', () => page.getByRole('button', { name: 'Vergrößern' }).click()],
    ['verschoben', async () => {
      await page.keyboard.press('h');
      await page.mouse.move(700, 450);
      await page.mouse.down();
      await page.mouse.move(560, 380, { steps: 5 });
      await page.mouse.up();
    }],
    ['Mausrad', async () => {
      await page.mouse.move(500, 300);
      await page.mouse.wheel(0, -300);
    }],
  ];
  for (const [name, action] of move) {
    await action();
    await page.waitForTimeout(3500);
    const png = await page.screenshot();
    picture = { width: 1440, data: decodePng(new Uint8Array(png)) };
    const [right, ...shifted] = await Promise.all(
      [
        { x: 0, y: 0 },
        { x: HEX_MM, y: 0 },
        { x: -HEX_MM, y: 0 },
        { x: 0, y: HEX_MM },
        { x: 0, y: -HEX_MM },
      ].map(agreement),
    );
    console.log(`${name}: ${(right! * 100).toFixed(1)} %, versetzt ${shifted.map((s) => (s * 100).toFixed(1)).join(' / ')} %`);
    await app.screenshot(`live-${name}`);
    expect(right).toBeGreaterThan(0.93);
    // Um ein Feld versetzt muss es überall schlechter passen.
    expect(right).toBeGreaterThan(Math.max(...shifted) + 0.01);
  }
  expect(app.errors).toEqual([]);
});
