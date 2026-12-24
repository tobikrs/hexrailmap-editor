import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { fieldCenter, fieldEdge, fieldVertices, vertexPoint } from '../../src/core/hex.ts';
import { terrainOf } from '../../src/core/plan.ts';
import { startApp, type App } from './helper.ts';
import { clickField, clickMap, dragMap, newPlan, savedPlan, showPlaces } from './map.ts';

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

test('Radierer macht Gelände zu Flachland, ein Zug ist ein Schritt', async () => {
  const { page } = app;
  await press('2');
  await dragMap(page, [fieldCenter(2, 4), fieldCenter(8, 4)]);
  await press('e');
  await clickField(page, 2, 4);
  expect(terrainOf(await savedPlan(page), '2,4')).toBe('land');
  await dragMap(page, [fieldCenter(4, 4), fieldCenter(8, 4)]);
  const plan = await savedPlan(page);
  expect([2, 3, 4, 5, 6, 7, 8].map((col) => terrainOf(plan, `${col},4`))).toEqual([
    'land', 'hill', 'land', 'land', 'land', 'land', 'land',
  ]);
  await press('Control+z');
  expect(terrainOf(await savedPlan(page), '6,4')).toBe('hill');
});

test('Wer auf einem Fluss ansetzt, behält die Hügel daneben', async () => {
  const { page } = app;
  await press('2');
  await clickField(page, 5, 4);
  await press('r');
  await dragMap(page, fieldVertices(5, 4).slice(0, 4).map(vertexPoint));
  expect((await savedPlan(page)).rivers.size).toBe(3);

  await press('e');
  // Entlang der rechten Kante, am Ende quer durch das Hügelfeld.
  const [a, b] = [vertexPoint(fieldVertices(5, 4)[1]!), vertexPoint(fieldVertices(5, 4)[2]!)];
  await dragMap(page, [{ x: a.x, y: (a.y + b.y) / 2 }, fieldCenter(5, 4)]);
  let plan = await savedPlan(page);
  expect(plan.rivers.has(fieldEdge(5, 4, 1))).toBe(false);
  expect(terrainOf(plan, '5,4')).toBe('hill');

  // Im Gelände angesetzt, radiert der Zug alles auf seinem Weg.
  const [c, d] = [vertexPoint(fieldVertices(5, 4)[2]!), vertexPoint(fieldVertices(5, 4)[3]!)];
  await dragMap(page, [fieldCenter(5, 4), { x: (c.x + d.x) / 2, y: (c.y + d.y) / 2 }]);
  plan = await savedPlan(page);
  expect(terrainOf(plan, '5,4')).toBe('land');
  expect(plan.rivers.has(fieldEdge(5, 4, 2))).toBe(false);
});

test('Auf einer Kante mit Fluss und Grenze nimmt ein Zug nur eine Linie, das Gelände bleibt', async () => {
  const { page } = app;
  await press('2');
  await clickField(page, 5, 4);
  const [a, b] = [vertexPoint(fieldVertices(5, 4)[1]!), vertexPoint(fieldVertices(5, 4)[2]!)];
  const middle = { x: a.x, y: (a.y + b.y) / 2 };
  await press('r');
  await clickMap(page, middle);
  await press('l');
  await clickMap(page, middle);
  await press('e');
  const state = async () => {
    const plan = await savedPlan(page);
    return [plan.rivers.size, plan.borders.size, terrainOf(plan, '5,4')];
  };
  expect(await state()).toEqual([1, 1, 'hill']);
  await dragMap(page, [middle, fieldCenter(5, 4)]);
  expect(await state()).toEqual([0, 1, 'hill']);
  await dragMap(page, [middle, fieldCenter(5, 4)]);
  expect(await state()).toEqual([0, 0, 'hill']);
  await clickField(page, 5, 4);
  expect(await state()).toEqual([0, 0, 'land']);
});

test('Übernommene Nummern werden frei und lassen sich gleich wieder vergeben', async () => {
  const { page } = app;
  await press('o');
  // Nur links: Rechts schweben die Eigenschaften über der Karte.
  for (let i = 0; i < 30; i++) await clickField(page, i % 6, 2 * Math.floor(i / 6));
  const names = page.getByLabel('Name', { exact: true });
  await names.fill('Letzter');
  await press('Enter');
  await page.getByRole('combobox', { name: 'Nummer 56 ändern' }).selectOption('11');
  await page.getByText(/^11 übernommen, .* hat jetzt keine Nummer mehr\. 56 ist wieder frei\.$/).waitFor();
  await showPlaces(page);
  await page.getByText('ohne Nummer', { exact: true }).waitFor();
  await app.screenshot('nummer-frei');

  await page.getByRole('button', { name: '56', exact: true }).click();
  const plan = await savedPlan(page);
  expect(plan.places.find((p) => p.name === 'Letzter')!.numbers).toEqual([11, 56]);
});
