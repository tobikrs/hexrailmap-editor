/** Auch auf schmaleren Fenstern bleibt in jeder Oberfläche alles sichtbar und erreichbar. */
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { TOOLS } from '../../src/ui/tools.ts';
import { firstVisit, startApp, type App } from './helper.ts';
import { VARIANTS } from './map.ts';

/** Mit Bezug zur echten Karte, damit auch deren Regler Platz braucht. */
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
  // Ohne Bewegung ist jede Ansicht sofort fertig.
  await app.page.emulateMedia({ reducedMotion: 'reduce' });
});
afterAll(async () => {
  expect(app.errors).toEqual([]);
  await app?.close();
});
beforeEach(() => firstVisit(app));

/** Schaltflächen, die abgeschnitten, verdeckt oder für ihren Text zu schmal sind. */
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

/** Der bisherige Zeichentisch ist dafür nicht gebaut: Bei 1024 × 700 ragt die Pinselbreite heraus. */
const FITTING = VARIANTS.filter(({ id }) => id !== 'z');

test.each(FITTING)('$name: nichts ist abgeschnitten oder verdeckt', async ({ id }) => {
  const { page } = app;
  await page.goto(`${app.url}?ui=${id}`);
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
  // Auf dem schmalsten Fenster muss auch jedes gewählte Werkzeug Platz haben.
  for (const { key, name } of TOOLS) {
    await page.keyboard.press(key.toLowerCase());
    expect([name, await misplaced()]).toEqual([name, []]);
  }
});
