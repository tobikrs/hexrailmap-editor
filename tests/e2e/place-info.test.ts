/** The card about a real town: appearing, staying, closing, the switch, and the tools that show none. */
import { readFileSync } from 'node:fs';
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { parsePlan } from '../../src/core/file.ts';
import { fieldCenter, parseField } from '../../src/core/hex.ts';
import { patient, startApp, WIKIMEDIA, type App } from './helper.ts';
import { fileMenu, toScreen } from './map.ts';

const plan = parsePlan(readFileSync(new URL('../../beispiele/deutschland.dampfross.json', import.meta.url), 'utf8'));
/** Real answers, by address. */
const stored: Record<string, unknown> = JSON.parse(
  readFileSync(new URL('../fixtures/wikimedia.json', import.meta.url), 'utf8'),
);
const LONG = 'Ein sehr langer Satz über eine Stadt, ihre Geschichte, ihre Häfen und ihre vielen Brücken, '.repeat(6);

let app: App;
let page: Page;
const asked: string[] = [];
/** Changes one answer for one test. */
let change: (url: string, body: any) => unknown = (_, body) => body;

beforeAll(async () => {
  app = await startApp({ width: 1440, height: 900 });
  ({ page } = app);
  const picture = await page.screenshot({ clip: { x: 0, y: 0, width: 500, height: 280 } });
  await page.context().route(WIKIMEDIA, (route) => {
    const url = route.request().url();
    asked.push(url);
    const headers = { 'access-control-allow-origin': '*' };
    if (route.request().resourceType() === 'image') {
      return route.fulfill({ body: picture, contentType: 'image/png', headers });
    }
    return route.fulfill({ json: change(url, structuredClone(stored[url] ?? {})) as object, headers });
  });
});
afterAll(async () => {
  expect(app.errors).toEqual([]);
  await app?.close();
});
beforeEach(async () => {
  change = (_, body) => body;
  // A fresh load forgets the answers.
  await page.evaluate(() => localStorage.removeItem('dampfross.ortsinfo'));
  await page.reload();
  await fileMenu(page, 'Beispiel öffnen');
  await page.locator('dialog').getByRole('button', { name: 'Deutschland' }).click();
  await page.getByText('Beispiel „Deutschland“ geöffnet.').waitFor();
  // The app starts with the brush, which shows no card.
  await page.keyboard.press('v');
  asked.length = 0;
});

const card = () => page.getByRole('group', { name: 'Ortsinfo' });
const gone = () => card().waitFor({ state: 'detached', timeout: patient(3_000) });

async function spot(name: string) {
  const { col, row } = parseField(plan.places.find((p) => p.name === name)!.field);
  return toScreen(page, fieldCenter(col, row));
}
async function hover(name: string): Promise<void> {
  const { x, y } = await spot(name);
  await page.mouse.move(x - 20, y);
  await page.mouse.move(x, y);
}
/** Long enough for the card to have come if it were to come. */
const rest = () => page.waitForTimeout(900);

test('resting on a town shows photo, text, link and credits, and only then asks', async () => {
  await rest();
  expect(asked).toEqual([]);
  await hover('Kiel');
  await card().waitFor();
  await expect.poll(() => card().innerText()).toContain('Kiel ist die Landeshauptstadt Schleswig-Holsteins.');
  const link = card().getByRole('link', { name: /Weiterlesen auf Wikipedia/ });
  expect(await link.getAttribute('href')).toBe('https://de.wikipedia.org/wiki/Kiel');
  expect(await link.getAttribute('rel')).toContain('noopener');
  expect(await card().locator('.credit').innerText()).toMatch(/Foto: .+, .+\s+Text: Wikipedia, CC BY-SA 4\.0/);
  await card().locator('img').evaluate((image: HTMLImageElement) => image.decode());
  await app.screenshot('ortsinfo-karte');

  // Kept: the same town asks nothing again.
  const before = asked.length;
  await page.mouse.move(5, 450);
  await gone();
  await hover('Kiel');
  await card().waitFor();
  expect(asked.length).toBe(before);
});

test('the card stays while the pointer is on it, and Esc closes it without losing the selection', async () => {
  const { x, y } = await spot('Kiel');
  await page.mouse.click(x, y);
  await hover('Kiel');
  await card().waitFor();
  const box = (await card().boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + box.height / 2, { steps: 5 });
  await page.waitForTimeout(700);
  expect(await card().count()).toBe(1);
  await page.mouse.move(5, 450, { steps: 3 });
  await gone();

  await hover('Kiel');
  await card().waitFor();
  await page.keyboard.press('Escape');
  await gone();
  // The selection is still there, and the card stays away until the pointer has left.
  expect(await page.getByRole('complementary', { name: 'Eigenschaften' }).getByTestId('ortsinfo').count()).toBe(1);
  await page.mouse.move(x + 1, y + 1);
  await rest();
  expect(await card().count()).toBe(0);
  await page.mouse.move(5, 450);
  await hover('Kiel');
  await card().waitFor();
});

test('a selected town shows the same beside the plan, reached through the list', async () => {
  await page.getByRole('button', { name: 'Ortsliste', exact: true }).click();
  await page.getByRole('button', { name: /Kiel/ }).click();
  const panel = page.getByRole('complementary', { name: 'Eigenschaften' });
  await panel.getByTestId('ortsinfo').getByText('Kiel ist die Landeshauptstadt').waitFor();
  await panel.getByRole('link', { name: /Weiterlesen/ }).waitFor();
  // The list stays in the window below it.
  const list = (await panel.getByRole('button', { name: /Kiel/ }).boundingBox())!;
  expect(list.y + list.height).toBeLessThanOrEqual(900);
  await app.screenshot('ortsinfo-seitenspalte');
});

test('drawing tools show no card and ask nothing', async () => {
  for (const tool of ['Gelände', 'Fluss', 'Radierer']) {
    await page.getByRole('navigation', { name: 'Werkzeuge' }).getByRole('button', { name: new RegExp(tool) }).click();
    await hover('Kiel');
    await rest();
    expect(await card().count()).toBe(0);
  }
  expect(asked).toEqual([]);
  await page.getByRole('navigation', { name: 'Werkzeuge' }).getByRole('button', { name: /Schieben/ }).click();
  await hover('Kiel');
  await card().waitFor();
});

test('nothing opens while dragging', async () => {
  const { x, y } = await spot('Kiel');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await rest();
  expect(await card().count()).toBe(0);
  await page.mouse.up();
});

test('switched off in the menu, nothing is asked, also after a reload', async () => {
  await page.getByRole('button', { name: 'Datei', exact: true }).click();
  const entry = page.getByRole('menuitemcheckbox', { name: /Ortsinfo/ });
  expect(await entry.getAttribute('aria-checked')).toBe('true');
  await entry.click();
  await hover('Kiel');
  await rest();
  const { x, y } = await spot('Kiel');
  await page.mouse.click(x, y);
  await rest();
  expect(await page.getByTestId('ortsinfo').count()).toBe(0);
  expect(asked).toEqual([]);
  await page.reload();
  await page.getByRole('button', { name: 'Datei', exact: true }).click();
  expect(await entry.getAttribute('aria-checked')).toBe('false');
});

test('without a license there is no photo, a long text stays in the window', async () => {
  change = (url, body) => {
    if (url.startsWith('https://commons.')) delete body.query.pages[0].imageinfo[0].extmetadata.LicenseShortName;
    else if (url.includes('titles=Kiel')) body.query.pages[0].extract = `${LONG}Ende. ${LONG}Ende.`;
    return body;
  };
  await page.setViewportSize({ width: 900, height: 560 });
  await page.keyboard.press('0');
  await hover('Kiel');
  await card().waitFor();
  expect(await card().locator('img').count()).toBe(0);
  expect(await card().innerText()).not.toContain('Foto:');
  const box = (await card().boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(900);
  expect(box.y + box.height).toBeLessThanOrEqual(560);
  await app.screenshot('ortsinfo-lang-ohne-foto');
  await page.setViewportSize({ width: 1440, height: 900 });
});

test('at the edge of the window the card turns to the other side', async () => {
  // Pan until the town is near the lower right corner.
  await page.getByRole('navigation', { name: 'Werkzeuge' }).getByRole('button', { name: /Schieben/ }).click();
  const from = await spot('Kiel');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(1340, 840, { steps: 5 });
  await page.mouse.up();
  await hover('Kiel');
  await card().waitFor();
  await card().locator('img').evaluate((image: HTMLImageElement) => image.decode());
  const box = (await card().boundingBox())!;
  const at = await spot('Kiel');
  expect(box.x + box.width).toBeLessThan(at.x);
  expect(box.y + box.height).toBeLessThanOrEqual(900);
  await app.screenshot('ortsinfo-rand');
});

test('a silent service shows nothing and is not an error', async () => {
  change = () => ({});
  await hover('Kiel');
  await rest();
  expect(await card().count()).toBe(0);
  expect(asked.length).toBeGreaterThan(0);
});
