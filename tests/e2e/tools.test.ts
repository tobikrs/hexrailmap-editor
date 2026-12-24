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

test('Gelände malen, füllen und rückgängig: ein Strich ist ein Schritt', async () => {
  const { page } = app;
  await press('3');
  await dragMap(page, [fieldCenter(1, 2), fieldCenter(7, 2)]);
  let plan = await savedPlan(page);
  for (let col = 1; col <= 7; col++) expect(terrainOf(plan, `${col},2`)).toBe('sea');

  await page.getByRole('button', { name: 'Rückgängig' }).click();
  plan = await savedPlan(page);
  expect(plan.terrain.every((t) => t === 'land')).toBe(true);
  await press('Control+y');
  await press('f');
  await press('2');
  await clickField(page, 8, 4);
  plan = await savedPlan(page);
  expect(terrainOf(plan, '8,4')).toBe('hill');
  expect(terrainOf(plan, '4,2')).toBe('sea');
});

test('Fluss entlang der Kanten ziehen, Kante umschalten, löschen', async () => {
  const { page } = app;
  await press('r');
  const corners = fieldVertices(5, 4);
  await dragMap(page, corners.slice(0, 4).map(vertexPoint));
  expect([...(await savedPlan(page)).rivers].sort()).toEqual(
    [0, 1, 2].map((d) => fieldEdge(5, 4, d)).sort(),
  );
  const mid = { x: fieldCenter(5, 4).x + 6, y: fieldCenter(5, 4).y };
  await clickMap(page, mid);
  expect((await savedPlan(page)).rivers.size).toBe(2);
  await press('Control+z');
  await press('Control+z');
  expect((await savedPlan(page)).rivers.size).toBe(0);
});

test('Ort setzen, benennen, verschieben, umnummerieren', async () => {
  const { page } = app;
  await press('o');
  await clickField(page, 3, 3);
  await page.keyboard.type('Köln');
  await clickField(page, 6, 3);
  await page.keyboard.type('Gießen');
  await press('Enter');
  await dragMap(page, [fieldCenter(6, 3), fieldCenter(8, 5)]);
  await page.getByLabel('Nummer 12 ändern').selectOption('11');
  await page.getByText('11 übernommen, Köln hat jetzt keine Nummer mehr. 12 ist wieder frei.').waitFor();
  const plan = await savedPlan(page);
  expect(plan.places).toMatchObject([
    { name: 'Köln', numbers: [], field: '3,3' },
    { name: 'Gießen', numbers: [11], field: '8,5' },
  ]);
  await press('Delete');
  expect((await savedPlan(page)).places).toHaveLength(1);
});

test('Stadtpunkt setzen, benennen und zum Ort machen', async () => {
  const { page } = app;
  await press('p');
  await clickField(page, 4, 4);
  await page.getByLabel('Name', { exact: true }).fill('Celle');
  await page.keyboard.press('Enter');
  await page.getByText('Nur zur Orientierung, spielt nicht mit.').waitFor();
  expect((await savedPlan(page)).places).toMatchObject([{ kind: 'dot', name: 'Celle', numbers: [], field: '4,4' }]);
  await showPlaces(page);
  await page.getByRole('heading', { name: 'Stadtpunkte, nicht im Spiel (1)' }).waitFor();
  await app.screenshot('stadtpunkt');
  await page.getByRole('combobox', { name: 'Art' }).selectOption('town');
  expect((await savedPlan(page)).places).toMatchObject([{ kind: 'town', name: 'Celle', numbers: [11] }]);
});

test('Mehrere Nummern vergeben, übernehmen, entfernen, rückgängig', async () => {
  const { page } = app;
  await press('o');
  await clickField(page, 3, 3);
  await page.keyboard.type('Köln');
  await clickField(page, 6, 3);
  await page.keyboard.type('Berlin');
  await press('Enter');
  const numbers = async () => (await savedPlan(page)).places.map((p) => p.numbers);
  const add = page.getByLabel('Nummer hinzufügen');

  await showPlaces(page);
  await add.selectOption('13');
  await page.getByText('2 Orte, 3 von 36 Nummern vergeben').waitFor();
  await page.getByRole('button', { name: '12/13 Berlin' }).waitFor();
  await add.selectOption('11');
  await page.getByText('11 übernommen, Köln hat jetzt keine Nummer mehr.').waitFor();
  expect(await numbers()).toEqual([[], [11, 12, 13]]);
  expect(await add.count()).toBe(0);
  await app.screenshot('mehrfachnummern');

  await page.getByRole('button', { name: 'Nummer 12 entfernen' }).click();
  expect(await numbers()).toEqual([[], [11, 13]]);
  await page.getByRole('button', { name: 'Neu nummerieren' }).click();
  const renumbered = await numbers();
  expect(renumbered.map((n) => n.length)).toEqual([1, 2]);
  expect(renumbered[1]![1]).toBe(renumbered[1]![0]! + 1);

  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Rückgängig' }).click();
  expect(await numbers()).toEqual([[11], [12, 13]]);
});

test('Fähre anlegen, Hafen erscheint, Hinweis ohne Wasserverbindung', async () => {
  const { page } = app;
  await press('b');
  await press('3');
  await dragMap(page, [fieldCenter(0, 4), fieldCenter(11, 4)]);
  await press('t');
  await clickField(page, 5, 3);
  await clickField(page, 5, 5);
  let plan = await savedPlan(page);
  expect(plan.ferries).toHaveLength(1);
  expect(plan.harbours.map((h) => h.field).sort()).toEqual(['5,3', '5,5']);

  await clickField(page, 0, 0);
  await page.getByText('Fähren beginnen und enden auf einem Landfeld am Wasser.').waitFor();

  await press('e');
  await dragMap(page, [fieldCenter(3, 4), fieldCenter(8, 4)]);
  plan = await savedPlan(page);
  expect(plan.ferries).toEqual([]);
  expect(plan.harbours).toEqual([]);
});

test('Grenze ziehen, Kante umschalten, mit Umschalt und Radierer löschen, rückgängig', async () => {
  const { page } = app;
  const edges = async () => [...(await savedPlan(page)).borders].sort();
  const sides = (...directions: number[]) => directions.map((d) => fieldEdge(5, 4, d)).sort();
  await press('l');
  const corners = fieldVertices(5, 4).map(vertexPoint);
  await dragMap(page, corners.slice(0, 4));
  expect(await edges()).toEqual(sides(0, 1, 2));
  await app.screenshot('grenze');

  // Klick auf eine Kante schaltet um, ein Zug mit Umschalt löscht.
  const mid = { x: fieldCenter(5, 4).x + 6, y: fieldCenter(5, 4).y };
  await clickMap(page, mid);
  expect(await edges()).toEqual(sides(0, 2));
  await clickMap(page, mid);
  await page.keyboard.down('Shift');
  await dragMap(page, corners.slice(0, 3));
  await page.keyboard.up('Shift');
  expect(await edges()).toEqual(sides(2));

  await press('Control+z');
  expect(await edges()).toEqual(sides(0, 1, 2));

  // Auf derselben Kante wie ein Fluss: Ein Radierzug nimmt nur den Fluss.
  await press('r');
  await clickMap(page, mid);
  await press('e');
  await dragMap(page, [mid, { x: mid.x, y: mid.y + 2 }]);
  expect((await savedPlan(page)).rivers.size).toBe(0);
  expect(await edges()).toEqual(sides(0, 1, 2));
  await clickMap(page, mid);
  expect(await edges()).toEqual(sides(0, 2));
  // Jeder Zug und jeder Klick ist ein Schritt: gezogen, zweimal umgeschaltet, Fluss, zweimal radiert.
  for (let i = 0; i < 6; i++) await press('Control+z');
  expect(await edges()).toEqual([]);
});

test('Grenze auch auf dem Kartenrand, nicht am Wasser', async () => {
  const { page } = app;
  await press('l');
  // Die linke Kante von Feld A2 liegt zwischen Plan und Rand, seine Zeile ist eingerückt.
  const outline = fieldEdge(0, 1, 4);
  const at = { x: fieldCenter(0, 1).x - 6, y: fieldCenter(0, 1).y };
  await clickMap(page, at);
  expect([...(await savedPlan(page)).borders]).toEqual([outline]);
  await press('3');
  await press('b');
  await clickField(page, 6, 4);
  await press('l');
  await clickMap(page, { x: fieldCenter(6, 4).x + 6, y: fieldCenter(6, 4).y });
  await page.getByText('Grenzen liegen nur an Land, nicht am Wasser.').first().waitFor();
  expect([...(await savedPlan(page)).borders]).toEqual([outline]);
});
