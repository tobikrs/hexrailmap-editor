/** The dice panel in the editor: the three cases for the numbers, one step back each, hand work. */
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { serializePlan } from '../../src/core/file.ts';
import { createPlan, type Plan } from '../../src/core/plan.ts';
import { startApp, type App } from './helper.ts';
import { savedPlan, showPlaces } from './map.ts';

let app: App;

beforeAll(async () => {
  app = await startApp();
});
afterAll(async () => {
  expect(app.errors).toEqual([]);
  await app?.close();
});

const towns: [string, number[]][] = [
  ['Aurich', [11, 12]],
  ['Brake', [53]],
  ['Celle', [66]],
];
/** A small plan with drawn terrain and three numbered towns. */
const drawn: Plan = {
  ...createPlan(32, 24),
  places: towns.map(([name, numbers], i) => ({ id: `o${i}`, kind: 'town', name, numbers, field: `${4 + 5 * i},5` })),
};
const hills = { ...drawn, terrain: drawn.terrain.map((t, i) => (i < 5 ? 'hill' : t)) } as Plan;

const panel = () => app.page.getByRole('dialog', { name: 'Würfel für diesen Plan' });
const button = (name: string) => panel().getByRole('button', { name, exact: true });
const radio = (name: RegExp) => panel().getByRole('radio', { name });
const numbersOf = (plan: Plan) => plan.places.map((p) => p.numbers);

async function load(plan: Plan): Promise<void> {
  await app.page
    .getByTestId('datei')
    .setInputFiles({ name: 'plan.dampfross.json', mimeType: 'application/json', buffer: Buffer.from(serializePlan(plan)) });
  await showPlaces(app.page);
}

/** Opens the panel, sets the dice from two W6 and returns once they show. */
async function choose(...clicks: string[]): Promise<void> {
  await app.page.getByRole('button', { name: 'Würfel ändern' }).click();
  await panel().waitFor();
  for (const name of clicks) await button(name).click();
}

async function takeOver(): Promise<void> {
  await button('Übernehmen').click();
  await panel().waitFor({ state: 'detached' });
}

async function undoTo(plan: Plan): Promise<void> {
  await app.page.getByRole('button', { name: 'Rückgängig' }).click();
  expect(await savedPlan(app.page)).toEqual(plan);
}

test('all numbers stay: keep is suggested, nothing drawn is lost', async () => {
  const { page } = app;
  await load(hills);
  const before = await savedPlan(page);

  await choose('Ein W6 weniger', 'Ein W8 mehr');
  expect(await radio(/^Behalten/).isChecked()).toBe(true);
  expect(await panel().innerText()).toContain('Alle 4 Nummern bleiben. 44 sind frei: 13, 14, 15, 16 …');
  await takeOver();
  expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Würfel ändern');
  await page.getByText('3 Orte, 4 von 48 Nummern vergeben').waitFor();

  const after = await savedPlan(page);
  expect(after).toEqual({ ...before, dice: [6, 8] });

  // Saved and opened again with these dice.
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Speichern' }).click()]);
  const file = await readFile(await download.path());
  await undoTo(before);
  await page.getByTestId('datei').setInputFiles({ name: 'w8.dampfross.json', mimeType: 'application/json', buffer: file });
  await page.getByText('3 Orte, 4 von 48 Nummern vergeben').waitFor();
  expect(await savedPlan(page)).toEqual(after);
});

test('numbers fall away: the panel names the towns before anything happens', async () => {
  const { page } = app;
  await load(hills);
  const before = await savedPlan(page);

  await choose('Ein W6 weniger', 'Ein W6 weniger', 'Ein W4 mehr', 'Ein W4 mehr');
  expect(await radio(/^Neu verteilen/).isChecked()).toBe(true);
  await radio(/^Behalten/).check();
  expect(await panel().innerText()).toContain('Diese 2 Orte verlieren dabei Nummern:');
  expect(await panel().getByTestId('verlierer').innerText()).toBe('Brake, Celle');
  await takeOver();
  const kept = await savedPlan(page);
  expect(numbersOf(kept)).toEqual([[11, 12], [], []]);
  expect(kept.terrain).toEqual(before.terrain);
  await undoTo(before);

  await choose('Ein W6 weniger', 'Ein W6 weniger', 'Ein W4 mehr', 'Ein W4 mehr');
  await takeOver();
  const dealt = await savedPlan(page);
  expect(numbersOf(dealt).map((n) => n.length)).toEqual([2, 1, 1]);
  expect(numbersOf(dealt).flat().every((n) => n <= 44)).toBe(true);
  expect(dealt.terrain).toEqual(before.terrain);
  await undoTo(before);
});

test('two digits to three: only dealing anew', async () => {
  const { page } = app;
  await load(hills);
  const before = await savedPlan(page);

  await choose('Ein W8 mehr');
  expect(await radio(/^Behalten/).isDisabled()).toBe(true);
  expect(await radio(/^Neu verteilen/).isChecked()).toBe(true);
  expect(await panel().innerText()).toContain('Geht nicht: Die Nummern werden dreistellig.');
  await takeOver();
  const after = await savedPlan(page);
  expect(after.dice).toEqual([6, 6, 8]);
  expect(numbersOf(after).map((n) => n.length)).toEqual([2, 1, 1]);
  expect(numbersOf(after).flat().every((n) => n >= 111)).toBe(true);
  await undoTo(before);
});

test('cancelling and unchanged dice leave no step; a plan without numbers has no such section', async () => {
  const { page } = app;
  await load(hills);
  const before = await savedPlan(page);
  const undo = () => page.getByRole('button', { name: 'Rückgängig' }).getAttribute('title');
  const label = await undo();

  await choose('Ein W8 mehr');
  // The keys of the editor are off while the panel is open.
  await page.keyboard.press('Delete');
  await page.keyboard.press('Escape');
  await panel().waitFor({ state: 'detached' });
  await choose();
  expect(await panel().getByText('Nummern im Plan').count()).toBe(0);
  await takeOver();
  expect(await undo()).toBe(label);
  expect(await savedPlan(page)).toEqual(before);

  await load(createPlan(12, 9));
  await choose('Ein W8 mehr');
  expect(await panel().getByText('Nummern im Plan').count()).toBe(0);
  await takeOver();
  expect((await savedPlan(page)).dice).toEqual([6, 6, 8]);
});

test('names the pages of the supplement in the print dialog', async () => {
  const { page } = app;
  const about = async (plan: Plan): Promise<string> => {
    await load(plan);
    await page.getByRole('button', { name: 'Drucken', exact: true }).click();
    const text = await page.getByRole('dialog').getByText(/Ortsliste und Baukosten/).innerText();
    await page.keyboard.press('Escape');
    await page.locator('dialog').waitFor({ state: 'detached' });
    return text;
  };
  expect(await about(drawn)).toBe('Ortsliste und Baukosten als A4-Seite im PDF');
  expect(await about({ ...drawn, dice: [8, 8] })).toBe('Ortsliste und Baukosten als 2 A4-Seiten im PDF');
});
