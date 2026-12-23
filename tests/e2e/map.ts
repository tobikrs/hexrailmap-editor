import { readFile } from 'node:fs/promises';
import type { Page } from 'playwright-core';
import { parsePlan } from '../../src/core/file.ts';
import { fieldCenter, type Point } from '../../src/core/hex.ts';
import type { Plan } from '../../src/core/plan.ts';

export const FIXTURE = new URL('../fixtures/beispiel.dampfross.json', import.meta.url).pathname;

/** Alle Oberflächen, geöffnet mit `?ui=<id>`; die erste ist der Standard. */
export const VARIANTS = [
  { id: 'd', name: 'Lotse' },
  { id: 'z', name: 'Zeichentisch' },
  { id: 'a', name: 'Aurora' },
  { id: 'b', name: 'Wabe' },
  { id: 'c', name: 'Abfahrt' },
];

/** Bildschirmpunkt zu einem Punkt des Plans in Millimetern. */
export const toScreen = (page: Page, point: Point): Promise<Point> =>
  page.getByTestId('karte').evaluate((svg, p) => {
    const at = new DOMPoint(p.x, p.y).matrixTransform((svg as SVGSVGElement).getScreenCTM()!);
    return { x: at.x, y: at.y };
  }, point);

export async function clickMap(page: Page, point: Point): Promise<void> {
  const { x, y } = await toScreen(page, point);
  await page.mouse.click(x, y);
}

export const clickField = (page: Page, col: number, row: number): Promise<void> =>
  clickMap(page, fieldCenter(col, row));

export async function dragMap(page: Page, points: Point[]): Promise<void> {
  const [start, ...rest] = await Promise.all(points.map((p) => toScreen(page, p)));
  await page.mouse.move(start!.x, start!.y);
  await page.mouse.down();
  for (const p of rest) await page.mouse.move(p.x, p.y, { steps: 6 });
  await page.mouse.up();
}

/** Der aktuelle Plan, gelesen aus der gespeicherten Datei. */
export async function savedPlan(page: Page): Promise<Plan> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Speichern' }).click(),
  ]);
  return parsePlan(await readFile(await download.path(), 'utf8'));
}

/** Eintrag aus dem Menü „Datei“ wählen. */
export async function fileMenu(page: Page, entry: string): Promise<void> {
  await page.getByRole('button', { name: 'Datei', exact: true }).click();
  await page.getByRole('menuitem', { name: entry }).click();
}

/** Ortsliste rechts aufklappen, falls sie zu ist. */
export async function showPlaces(page: Page): Promise<void> {
  const button = page.getByRole('button', { name: 'Ortsliste', exact: true });
  if ((await button.getAttribute('aria-pressed')) === 'false') await button.click();
}

/** Leerer kleiner Plan, 12 × 9 Felder. */
export async function newPlan(page: Page): Promise<void> {
  await fileMenu(page, 'Neuer Plan');
  await page.getByLabel('Spalten').fill('12');
  await page.getByLabel('Zeilen').fill('9');
  await page.getByRole('button', { name: 'Plan anlegen' }).click();
  await page.locator('dialog').waitFor({ state: 'detached' });
}
