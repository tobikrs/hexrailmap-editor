/** Jede Oberfläche muss alles können, was der Editor kann, und der Plan übersteht das Wechseln. */
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { parsePlan } from '../../src/core/file.ts';
import { boardSize, DEFAULT_COLS, DEFAULT_ROWS, fieldCenter, parseField } from '../../src/core/hex.ts';
import { terrainOf, TERRAIN_NAMES } from '../../src/core/plan.ts';
import { TERRAIN_KEYS, TOOLS } from '../../src/ui/tools.ts';
import { firstVisit, startApp, type App } from './helper.ts';
import { clickField, FIXTURE, fileMenu, savedPlan, showPlaces, toScreen, VARIANTS } from './map.ts';

const GERMANY = new URL('../../beispiele/deutschland.dampfross.json', import.meta.url).pathname;
const SIZE = boardSize(DEFAULT_COLS, DEFAULT_ROWS);

let app: App;
beforeAll(async () => {
  app = await startApp({ width: 1440, height: 900 });
  // Ohne Bewegung ist jede Ansicht sofort fertig.
  await app.page.emulateMedia({ reducedMotion: 'reduce' });
  // Kein Netz: Die Kartendienste sind hier nicht gefragt, nur ein Suchtreffer.
  await app.page.route(/openfreemap|amazonaws|photon/, (route) =>
    route.request().url().includes('photon')
      ? route.fulfill({
          json: {
            features: [
              { geometry: { coordinates: [10, 53.55] }, properties: { name: 'Hamburg', country: 'Deutschland' } },
            ],
          },
          headers: { 'access-control-allow-origin': '*' },
        })
      : route.abort(),
  );
});
afterAll(async () => {
  expect(app.errors.filter((e) => !e.includes('net::ERR_FAILED'))).toEqual([]);
  await app?.close();
});
beforeEach(() => firstVisit(app));

const button = (name: string | RegExp) =>
  app.page.getByRole('button', typeof name === 'string' ? { name, exact: true } : { name }).first();
const heading = (name: string) => app.page.getByRole('heading', { name }).waitFor();
async function closeDialog(): Promise<void> {
  await app.page.keyboard.press('Escape');
  await app.page.locator('dialog').waitFor({ state: 'detached' });
}

describe.each(VARIANTS)('Oberfläche $name', ({ id }) => {
  test('beginnen, malen, Ort setzen, rückgängig, alle Dialoge', async () => {
    const { page } = app;
    await page.goto(`${app.url}?ui=${id}`);
    await button(/^Aus echter Landschaft/).click();
    await heading('Aus echter Landschaft generieren');
    await closeDialog();
    await button(/^Leerer Plan/).click();

    for (const tool of TOOLS) {
      await button(tool.name).click();
      expect(await button(tool.name).getAttribute('aria-pressed')).toBe('true');
    }
    await button('Gelände').click();
    for (const { terrain } of TERRAIN_KEYS) await button(TERRAIN_NAMES[terrain]).click();
    await button('Meer').click();
    await button('Breit').click();
    await clickField(page, 5, 5);
    await button('Schmal').click();
    await button('Hügel').click();
    await clickField(page, 9, 9);
    let plan = await savedPlan(page);
    expect(['5,5', '4,5', '6,5', '9,9', '10,9'].map((f) => terrainOf(plan, f))).toEqual(
      ['sea', 'sea', 'sea', 'hill', 'land'],
    );
    await button('Rückgängig').click();
    expect(terrainOf(await savedPlan(page), '9,9')).toBe('land');
    await button('Wiederholen').click();

    await button('Ort').click();
    await clickField(page, 14, 8);
    await page.keyboard.type('Köln');
    await page.keyboard.press('Enter');
    plan = await savedPlan(page);
    expect(plan.places).toMatchObject([{ name: 'Köln', field: '14,8' }]);
    expect(await page.getByLabel('Name', { exact: true }).inputValue()).toBe('Köln');
    await page.getByTestId('schritt').getByText('Namen eintippen').waitFor();
    const place = await toScreen(page, fieldCenter(14, 8));
    await page.mouse.move(place.x, place.y);
    await page.getByTestId('feld').getByText('Köln').waitFor();

    await showPlaces(page);
    await page.getByText(/^1 Ort, 1 von 36/).waitFor();
    await page.getByTestId('pruefung').click();
    await heading('Prüfung');
    await fileMenu(page, 'Neuer Plan');
    await closeDialog();
    await button('Drucken').click();
    await heading('Drucken und exportieren');
    await closeDialog();
    await button('Tastenkürzel').click();
    await heading('Tastenkürzel');
    await closeDialog();

    const width = async () => (await page.locator('[data-testid=karte] .paper').boundingBox())!.width;
    const before = await width();
    await button('Vergrößern').click();
    expect(await width()).toBeGreaterThan(before);
    await button('Ganzen Plan zeigen').click();
    expect(await width()).toBeCloseTo(before, 0);
  });
});

test('Wechseln behält Plan und Verlauf, die Adresse merkt sich die Wahl', async () => {
  const { page } = app;
  await page.goto(app.url);
  await button(/^Leerer Plan/).click();
  await clickField(page, 5, 5);
  await button('Oberfläche').click();
  for (const { id, name } of VARIANTS) {
    await page.getByRole('radio', { name: new RegExp(`^${name}`) }).click();
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.ui)).toBe(id);
    // Der Standard braucht keine Angabe in der Adresse.
    if (id === VARIANTS[0]!.id) expect(page.url()).not.toContain('ui=');
    else expect(page.url()).toContain(`?ui=${id}`);
  }
  await page.keyboard.press('Escape');
  expect(terrainOf(await savedPlan(page), '5,5')).toBe('hill');
  await page.keyboard.press('Control+z');
  expect(terrainOf(await savedPlan(page), '5,5')).toBe('land');

  await page.reload();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.ui)).toBe('c');
  await button('Oberfläche').click();
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.ui)).toBe('d');
  expect(page.url()).not.toContain('ui=');
});

test('Wabe: Rechtsklick holt die Werkzeuge an den Zeiger, Rechtsziehen schiebt weiter die Karte', async () => {
  const { page } = app;
  await page.goto(`${app.url}?ui=b`);
  await button(/^Leerer Plan/).click();
  const comb = page.getByRole('group', { name: 'Werkzeuge am Zeiger' });
  await page.mouse.click(700, 450, { button: 'right' });
  await comb.getByRole('button', { name: 'Meer' }).click();
  await comb.waitFor({ state: 'detached' });
  await clickField(page, 15, 12);
  expect(terrainOf(await savedPlan(page), '15,12')).toBe('sea');

  await page.mouse.move(700, 450);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(760, 480, { steps: 3 });
  await page.mouse.up({ button: 'right' });
  expect(await comb.count()).toBe(0);
});

test('Lotse: Stichworte wählen Werkzeuge, zeigen Orte und suchen auf der echten Karte', async () => {
  const { page } = app;
  await page.goto(`${app.url}?ui=d`);
  await page.getByRole('combobox').fill('Hamburg');
  await page.keyboard.press('Enter');
  await page.locator('dialog').getByRole('button', { name: /^Hamburg/ }).waitFor();
  await closeDialog();

  await page.getByTestId('datei').setInputFiles(FIXTURE);
  await page.getByRole('combobox').waitFor();
  await page.keyboard.press('/');
  await page.keyboard.type('meer');
  await page.keyboard.press('Enter');
  await clickField(page, 16, 12);
  expect(terrainOf(await savedPlan(page), '16,12')).toBe('sea');
  await page.keyboard.press('Control+k');
  await page.keyboard.type('magdh');
  await page.keyboard.press('Enter');
  expect(await page.getByLabel('Name', { exact: true }).inputValue()).toBe('Magdheim');

  // Ohne Eingabe stehen die naheliegenden Schritte vorn; Escape zeigt wieder den nächsten Schritt.
  await page.keyboard.press('Control+k');
  await page.getByRole('listbox').getByRole('group', { name: 'Als Nächstes' }).waitFor();
  await page.keyboard.press('Escape');
  await page.getByTestId('schritt').waitFor();
});

test('Lotse: Karte ist groß, nichts liegt auf den Feldern, Eigenschaften weichen der Auswahl aus', async () => {
  const { page } = app;
  await page.goto(app.url);
  await page.getByTestId('datei').setInputFiles(GERMANY);
  await page.getByRole('slider', { name: 'Echte Karte' }).waitFor();
  await page.keyboard.press('b');
  const board = async () => {
    const [from, to] = await Promise.all([
      toScreen(page, { x: 0, y: 0 }),
      toScreen(page, { x: SIZE.width, y: SIZE.height }),
    ]);
    return { left: from.x, top: from.y, right: to.x, bottom: to.y };
  };
  const before = await board();
  expect(parseInt(await page.locator('output').innerText())).toBeGreaterThanOrEqual(80);
  for (const card of await page.locator('.lotse .card, .lotse .composer').all()) {
    const box = (await card.boundingBox())!;
    const apart =
      box.x + box.width <= before.left || box.x >= before.right || box.y + box.height <= before.top || box.y >= before.bottom;
    expect([await card.innerText(), apart]).toEqual([expect.any(String), true]);
  }

  await page.keyboard.press('v');
  const panel = page.getByRole('complementary', { name: 'Eigenschaften' });
  const plan = parsePlan(await readFile(GERMANY, 'utf8'));
  const places = [...plan.places].sort((a, b) => parseField(a.field).col - parseField(b.field).col);
  for (const place of [places[0]!, places.at(-1)!]) {
    const { col, row } = parseField(place.field);
    await clickField(page, col, row);
    expect(await page.getByLabel('Name', { exact: true }).inputValue()).toBe(place.name);
    const { x } = await toScreen(page, fieldCenter(col, row));
    const box = (await panel.boundingBox())!;
    expect(x < box.x || x > box.x + box.width).toBe(true);
    expect(await board()).toEqual(before);
    await page.keyboard.press('Escape');
  }
});
