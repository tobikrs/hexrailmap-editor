import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { fieldCenter, fieldEdge, fieldVertices, vertexPoint } from '../../src/core/hex.ts';
import { terrainOf } from '../../src/core/plan.ts';
import { startApp, type App } from './helper.ts';
import { clickField, clickMap, dragMap, newPlan, savedPlan } from './map.ts';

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
  await page.getByLabel(/^Nummer/).selectOption('11');
  const plan = await savedPlan(page);
  expect(plan.places).toMatchObject([
    { name: 'Köln', number: 12, field: '3,3' },
    { name: 'Gießen', number: 11, field: '8,5' },
  ]);
  await press('Delete');
  expect((await savedPlan(page)).places).toHaveLength(1);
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
