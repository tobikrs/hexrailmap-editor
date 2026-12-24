/** The dice panel in the map mode: limits, keyboard, the slider and taking over the plan. */
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { mapMode, startMapApp, unexpected, type MapApp } from './kartenmodus-helfer.ts';
import { fileMenu, savedPlan } from './map.ts';
import { patient } from './helper.ts';

vi.setConfig({ testTimeout: patient(90_000) });

let app: MapApp;
const { mode, shown, ready, moved, open, closed } = mapMode(() => app);

beforeAll(async () => {
  app = await startMapApp();
});
afterAll(async () => {
  expect(unexpected(app)).toEqual([]);
  await app?.close();
});

const slider = () => app.page.getByRole('slider', { name: 'Ortsnummern' });
const label = () => app.page.getByTestId('nummernzahl').innerText();
const panel = () => app.page.getByRole('dialog', { name: 'Würfel für diesen Plan' });
const button = (name: string) => panel().getByRole('button', { name, exact: true });
const count = (sides: number) => panel().getByTestId(`anzahl-w${sides}`).innerText();
const result = () => panel().getByTestId('wuerfelergebnis').innerText();
const announced = () => panel().getByRole('status').textContent();
const focused = () => app.page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent?.trim());
const openDice = async () => {
  await app.page.getByRole('button', { name: 'Würfel ändern' }).click();
  await panel().waitFor();
};
const gone = () => panel().waitFor({ state: 'detached' });
const locked = (name: string) => button(name).getAttribute('aria-disabled');

/** How many town numbers the label says, once the plan is finished. */
async function givenOf(most: number): Promise<number> {
  await ready();
  await expect.poll(label, { timeout: patient(30_000) }).toMatch(new RegExp(`^\\d+ von ${most}$`));
  return Number((await label()).split(' ')[0]);
}

test('plus, minus and both limits, by keyboard too; cancelling changes nothing', async () => {
  const { page } = app;
  await page.getByRole('button', { name: /^Plan aus echter Landschaft/ }).click();
  await ready();
  await page.getByLabel('Ort suchen').fill('Ostfriesland');
  await page.keyboard.press('Enter');
  const start = await shown();
  await page.getByRole('button', { name: /Ostfriesland/ }).click();
  await moved(start.key);
  await givenOf(36);
  expect(await page.getByTestId('wuerfelzeile').innerText()).toContain('2 × W6 bis 36 Nummern');

  await openDice();
  // Two W6: the panel starts on a button that does something.
  expect(await focused()).toBe('Ein W6 weniger');
  expect(await locked('Ein W4 weniger')).toBe('true');
  expect(await locked('Ein W4 mehr')).toBe('false');
  expect(await panel().getByText('Nummern im Plan').count()).toBe(0);

  // Upper limit of three dice, the focus stays on the locked button.
  await button('Ein W8 mehr').focus();
  await page.keyboard.press('Enter');
  expect(await count(8)).toBe('1');
  for (const sides of [4, 6, 8, 10]) expect(await locked(`Ein W${sides} mehr`)).toBe('true');
  expect(await focused()).toBe('Ein W8 mehr');
  await page.keyboard.press('Space');
  expect(await count(8)).toBe('1');
  expect(await result()).toContain('Bis zu 96 Ortsnummern');
  expect(await result()).toContain('5, 3 und 7 ist der Ort 237');
  expect(await announced()).toContain('1 × W8. Bis zu 96 Ortsnummern, 111 bis 268.');

  // Below two dice nothing can be taken over.
  await button('Ein W8 weniger').click();
  await button('Ein W6 weniger').click();
  await button('Ein W6 weniger').click();
  expect(await count(6)).toBe('0');
  expect(await locked('Ein W6 weniger')).toBe('true');
  expect(await focused()).toBe('Ein W6 weniger');
  expect(await result()).toContain('Mindestens zwei Würfel');
  expect(await locked('Übernehmen')).toBe('true');
  await button('Übernehmen').click({ force: true });
  expect(await panel().count()).toBe(1);

  await button('Zurück auf 2 × W6').click();
  expect(await count(6)).toBe('2');
  await button('Ein W6 weniger').click();
  await button('Ein W10 mehr').click();
  expect(await result()).toContain('Die 10 zählt als 0.');
  expect(await result()).toContain('3 und 10 ist der Ort 30');

  // Escape closes the panel only, not the map mode, and the focus goes back.
  await page.keyboard.press('Escape');
  await gone();
  expect(await mode().count()).toBe(1);
  expect(await focused()).toBe('Würfel ändern');
  expect(await page.getByTestId('wuerfelzeile').innerText()).toContain('2 × W6');
  await openDice();
  expect(await count(10)).toBe('0');
  await button('Abbrechen').click();
  await gone();
  expect(await focused()).toBe('Würfel ändern');
});

test('the dice are a setting of the map mode and the slider stays at its stop', async () => {
  const { page } = app;
  await openDice();
  await button('Ein W6 weniger').click();
  await button('Ein W6 weniger').click();
  await button('Ein W8 mehr').click();
  await button('Ein W8 mehr').click();
  await button('Übernehmen').click();
  await gone();
  expect(await focused()).toBe('Würfel ändern');
  expect(await slider().getAttribute('max')).toBe('64');
  expect(await slider().inputValue()).toBe('64');
  const given = await givenOf(64);
  expect(given).toBeGreaterThan(36);
  await page.getByRole('button', { name: 'Neuen Plan anlegen' }).click();
  await closed();

  const plan = await savedPlan(page);
  expect(plan.dice).toEqual([8, 8]);
  expect(plan.settings?.numbers).toBe(64);
  expect(plan.places.filter((p) => p.kind === 'town').flatMap((p) => p.numbers)).toHaveLength(given);

  // Saved, opened again: the file keeps the dice.
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Speichern' }).click()]);
  const file = await download.path();
  await fileMenu(page, 'Neuer leerer Plan');
  await page.getByRole('button', { name: 'Plan anlegen' }).click();
  await page.getByTestId('datei').setInputFiles({ name: 'acht.dampfross.json', mimeType: 'application/json', buffer: await (await import('node:fs/promises')).readFile(file) });
  expect((await savedPlan(page)).dice).toEqual([8, 8]);

  // A wish below the stop stays; taking over counts the dice as a change.
  await open();
  await slider().fill('30');
  expect(await label()).toMatch(/^(höchstens 30|\d+ von 64)$/);
  await expect.poll(label, { timeout: patient(30_000) }).toBe('30 von 64');
  await openDice();
  await button('Ein W8 weniger').click();
  await button('Ein W6 mehr').click();
  await button('Übernehmen').click();
  await gone();
  expect(await slider().inputValue()).toBe('30');
  expect(await slider().getAttribute('max')).toBe('48');
  await expect.poll(label, { timeout: patient(30_000) }).toBe('30 von 48');
  await page.getByRole('button', { name: 'Ausschnitt übernehmen' }).click();
  await closed();
  const changed = await savedPlan(page);
  expect(changed.dice).toEqual([6, 8]);
  expect(changed.settings?.numbers).toBe(30);

  // One step back.
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  expect((await savedPlan(page)).dice).toEqual([8, 8]);
});

test('with more numbers than places the slider names what was really given', async () => {
  const { page } = app;
  await open();
  await openDice();
  for (const name of ['Ein W8 weniger', 'Ein W8 weniger', 'Ein W10 mehr', 'Ein W10 mehr', 'Ein W10 mehr']) await button(name).click();
  await button('Übernehmen').click();
  await gone();
  await slider().fill('200');
  const given = await givenOf(200);
  expect(given).toBeLessThan(200);
  await page.getByRole('button', { name: 'Ausschnitt übernehmen' }).click();
  await closed();
  const plan = await savedPlan(page);
  expect(plan.dice).toEqual([10, 10, 10]);
  expect(plan.places.filter((p) => p.kind === 'town').flatMap((p) => p.numbers)).toHaveLength(given);
});
