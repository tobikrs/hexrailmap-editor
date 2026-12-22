import { afterAll, beforeAll, expect, test } from 'vitest';
import { startApp, type App } from './helper.ts';

let app: App;
beforeAll(async () => {
  app = await startApp();
});
afterAll(async () => {
  await app?.close();
});

test('Startseite lädt auf Deutsch und ohne Konsolenfehler', async () => {
  await app.page.getByRole('heading', { name: 'Dampfross Map-Editor' }).waitFor();
  expect(await app.page.title()).toBe('Dampfross Map-Editor');
  expect(await app.page.locator('html').getAttribute('lang')).toBe('de');
  await app.screenshot('start');
  expect(app.errors).toEqual([]);
});

test('Chromium stellt WebGL bereit', async () => {
  const webgl = await app.page.evaluate(() =>
    Boolean(document.createElement('canvas').getContext('webgl2')),
  );
  expect(webgl).toBe(true);
});
