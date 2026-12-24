/** Vorschau unter dem Zeiger und nächster Schritt in der Statuszeile. */
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { fieldCenter, fieldEdge, type Point } from '../../src/core/hex.ts';
import { startApp, type App } from './helper.ts';
import { clickField, clickMap, dragMap, newPlan, savedPlan, toScreen } from './map.ts';

let app: App;
beforeAll(async () => {
  app = await startApp({ width: 1440, height: 900 });
});
afterAll(async () => {
  expect(app.errors).toEqual([]);
  await app?.close();
});
beforeEach(() => newPlan(app.page));

const press = (key: string) => app.page.keyboard.press(key);
const target = () => app.page.getByTestId('treffer');
const step = () => app.page.getByTestId('schritt').innerText();

async function pointAt(point: Point): Promise<void> {
  const { x, y } = await toScreen(app.page, point);
  await app.page.mouse.move(x, y);
}
const fields = () =>
  target()
    .locator('[data-feld]')
    .evaluateAll((all) => all.map((e) => e.getAttribute('data-feld')).sort());
const kind = () => target().getAttribute('data-art');

test('Pinsel zeigt genau die Felder, die er färbt', async () => {
  const { page } = app;
  await press('b');
  await press('3');
  await pointAt(fieldCenter(5, 4));
  expect(await fields()).toEqual(['5,4']);
  await press('#');
  await pointAt(fieldCenter(6, 4));
  const shown = await fields();
  expect(shown).toHaveLength(7);
  await clickField(page, 6, 4);
  const plan = await savedPlan(page);
  const painted = plan.terrain.flatMap((t, i) =>
    t === 'sea' ? [`${i % plan.cols},${Math.floor(i / plan.cols)}`] : [],
  );
  expect(painted.sort()).toEqual(shown);
  await press('#');
});

test('Flusswerkzeug zeigt die Kante, die der Klick setzt', async () => {
  const { page } = app;
  await press('r');
  expect(await step()).toMatch(/^An den Kanten entlangziehen/);
  const edge = { x: fieldCenter(5, 4).x + 6, y: fieldCenter(5, 4).y };
  await pointAt(edge);
  expect(await kind()).toBe('add');
  const shown = await target().locator('[data-kante]').getAttribute('data-kante');
  await clickMap(page, edge);
  expect([...(await savedPlan(page)).rivers]).toEqual([shown]);
  expect([0, 1, 2, 3, 4, 5].map((d) => fieldEdge(5, 4, d))).toContain(shown);
  await pointAt({ x: edge.x + 0.3, y: edge.y });
  // Ein zweiter Klick würde sie wieder löschen.
  expect(await kind()).toBe('remove');
});

test('Statuszeile führt durch die Fähre und sagt, warum etwas nicht geht', async () => {
  const { page } = app;
  await press('t');
  expect(await step()).toMatch(/^Fähren brauchen Wasser/);
  await press('3');
  await dragMap(page, [fieldCenter(0, 4), fieldCenter(11, 4)]);
  await press('t');
  await page.mouse.move(5, 5);
  expect(await step()).toMatch(/^Ersten Hafen anklicken/);
  await pointAt(fieldCenter(5, 1));
  expect(await kind()).toBe('blocked');
  expect(await step()).toMatch(/direkt am Wasser/);
  await clickField(page, 5, 3);
  expect(await step()).toMatch(/^Zweiten Hafen anklicken/);
  await pointAt(fieldCenter(8, 5));
  expect(await kind()).toBe('add');
  await target().locator('polyline.line').waitFor({ state: 'attached' });
  await app.screenshot('treffer-faehre');
  await press('Escape');
  await page.mouse.move(5, 5);
  expect(await step()).toMatch(/^Ersten Hafen anklicken/);
  expect((await savedPlan(page)).ferries).toEqual([]);
});

test('Ort: gesperrtes Feld, Setzen, Auswählen und Radieren', async () => {
  const { page } = app;
  await press('3');
  await clickField(page, 2, 2);
  await press('o');
  await pointAt(fieldCenter(2, 2));
  expect(await kind()).toBe('blocked');
  expect(await step()).toBe('Orte brauchen Flachland oder Hügel.');
  await clickField(page, 5, 4);
  expect(await step()).toMatch(/^Namen eintippen/);
  await page.keyboard.type('Köln');
  await press('Enter');
  await press('v');
  await pointAt({ x: fieldCenter(5, 4).x + 1, y: fieldCenter(5, 4).y });
  expect(await kind()).toBe('pick');
  await press('e');
  await pointAt(fieldCenter(5, 4));
  expect([await kind(), await fields()]).toEqual(['remove', ['5,4']]);
});

test('Leertaste löst eine angesprungene Schaltfläche aus', async () => {
  const { page } = app;
  // Weg von der Karte, sonst schiebt die Leertaste sie.
  await page.getByRole('button', { name: 'Radierer' }).hover();
  await page.getByRole('button', { name: 'Fluss' }).focus();
  await press(' ');
  expect(await page.getByRole('button', { name: 'Fluss' }).getAttribute('aria-pressed')).toBe('true');
});

test('Kartenrand lässt sich malen und radieren, trägt aber keine Orte', async () => {
  const { page } = app;
  const rim = { x: 2.5, y: fieldCenter(0, 1).y };
  await press('b');
  await press('3');
  await pointAt(rim);
  expect(await fields()).toEqual(['-1,1']);
  expect(await page.getByTestId('feld').innerText()).toBe('Kartenrand: Flachland, nicht im Spiel');
  await clickMap(page, rim);
  expect([...(await savedPlan(page)).rim]).toEqual([['-1,1', 'sea']]);
  await app.screenshot('kartenrand');

  await press('o');
  await pointAt(rim);
  expect(await kind()).toBe('blocked');
  expect(await step()).toMatch(/gehört nicht zum Spiel/);
  await clickMap(page, rim);
  expect((await savedPlan(page)).places).toEqual([]);

  await press('e');
  await pointAt(rim);
  expect(await kind()).toBe('remove');
  await clickMap(page, rim);
  expect((await savedPlan(page)).rim.size).toBe(0);
});
