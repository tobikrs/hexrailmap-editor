/** On narrower windows too, everything stays visible and reachable. */
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { TOOLS } from '../../src/ui/tools.ts';
import { firstVisit, startApp, type App } from './helper.ts';

/** With a reference to the real map, so that its slider needs room too. */
const PLAN = new URL('../../beispiele/deutschland.dampfross.json', import.meta.url).pathname;

const SIZES = [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 1024, height: 768 },
  { width: 1024, height: 700 },
];

let app: App;
beforeAll(async () => {
  app = await startApp();
  // Without motion every view is finished right away.
  await app.page.emulateMedia({ reducedMotion: 'reduce' });
});
afterAll(async () => {
  expect(app.errors).toEqual([]);
  await app?.close();
});
beforeEach(() => firstVisit(app));

/** Buttons that are cut off, covered or too narrow for their text. */
const misplaced = (): Promise<string[]> =>
  app.page.evaluate(() => {
    const found: string[] = [];
    for (const element of document.querySelectorAll<HTMLElement>('button, input:not([hidden]), select')) {
      if (!element.checkVisibility({ visibilityProperty: true }) || element.closest('[popover]')) continue;
      const box = element.getBoundingClientRect();
      const name = element.innerText?.trim() || element.ariaLabel || element.title;
      const at = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      if (box.left < 0 || box.top < 0 || box.right > innerWidth + 0.5 || box.bottom > innerHeight + 0.5) {
        found.push(`${name}: abgeschnitten`);
      } else if (!at || !(element.contains(at) || at.contains(element))) found.push(`${name}: verdeckt`);
      const label = element.querySelector('.label, .name');
      if (label && label.getBoundingClientRect().width > box.width) found.push(`${name}: Text zu breit`);
    }
    return found;
  });

test('nothing is cut off or covered', async () => {
  const { page } = app;
  await page.goto(app.url);
  await page.getByRole('button', { name: /^Leerer Plan/ }).waitFor();
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await page.waitForTimeout(200);
    expect([size.width, await misplaced()]).toEqual([size.width, []]);
  }
  await page.getByTestId('datei').setInputFiles(PLAN);
  await page.getByRole('slider', { name: 'Echte Karte' }).waitFor();
  await page.keyboard.press('b');
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await page.waitForTimeout(200);
    expect([size.width, await misplaced()]).toEqual([size.width, []]);
  }
  // On the narrowest window there must be room for every selected tool too.
  for (const { key, name } of TOOLS) {
    await page.keyboard.press(key.toLowerCase());
    expect([name, await misplaced()]).toEqual([name, []]);
  }
});
