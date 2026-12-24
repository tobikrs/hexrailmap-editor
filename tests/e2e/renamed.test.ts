/** A plan that the app saved in the browser before it got its new name opens as before. */
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { parsePlan } from '../../src/core/file.ts';
import { firstVisit, startApp, type App } from './helper.ts';
import { FIXTURE, savedPlan } from './map.ts';

let app: App;
let text: string;
beforeAll(async () => {
  app = await startApp();
  text = await readFile(FIXTURE, 'utf8');
  // An empty page of the same origin, to store something without starting the app.
  await app.page.route('**/leer', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<link rel="icon" href="data:,">' }),
  );
});
afterAll(async () => {
  expect(app.errors).toEqual([]);
  await app?.close();
});
beforeEach(() => firstVisit(app));

/** The names of the old app, written out on purpose: whoever changes one loses the plans of users. */
async function opensAfter(store: (saved: string) => void | Promise<void>): Promise<void> {
  const { page } = app;
  await page.goto(`${app.url}leer`);
  await page.evaluate(store, text);
  await page.goto(app.url);
  await page.getByRole('button', { name: 'Ortsliste' }).waitFor();
  const plan = await savedPlan(page);
  expect(plan.title).toBe(parsePlan(text).title);
  expect(plan.places).toEqual(parsePlan(text).places);
}

test('from IndexedDB', () =>
  opensAfter(
    (saved) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('keyval-store');
        open.onupgradeneeded = () => open.result.createObjectStore('keyval');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const transaction = open.result.transaction('keyval', 'readwrite');
          transaction.objectStore('keyval').put(saved, 'aktueller-plan');
          transaction.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      }),
  ));

test('from what a closed page left in localStorage', () =>
  opensAfter((saved) => localStorage.setItem('dampfross-ungesichert', JSON.stringify({ text: saved, replaced: [] }))));
