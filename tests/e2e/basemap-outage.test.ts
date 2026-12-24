/** The real map behind the plan says which of its services does not answer. */
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { patient } from './helper.ts';
import { mapMode, startMapApp, unexpected, type MapApp } from './map-mode-helper.ts';

vi.setConfig({ testTimeout: patient(90_000) });

let app: MapApp;
const { closed, ready } = mapMode(() => app);
beforeAll(async () => {
  app = await startMapApp();
});
afterAll(async () => {
  expect(unexpected(app).filter((error) => !/AJAXError|Failed to fetch|ERR_INTERNET/.test(error))).toEqual([]);
  await app?.close();
});

test('each service by its name', async () => {
  const { page } = app;
  await page.getByRole('button', { name: /^Plan aus echter Landschaft/ }).click();
  await ready();
  await page.getByRole('button', { name: 'Neuen Plan anlegen' }).click();
  await closed();
  const slider = page.getByRole('slider', { name: 'Echte Karte' });
  for (const [service, message] of [
    [/amazonaws/, 'Der Höhendienst antwortet nicht. Die echte Karte ist unvollständig.'],
    [/openfreemap/, 'Der Kartendienst OpenFreeMap antwortet nicht. Die echte Karte ist unvollständig.'],
  ] as const) {
    // A fresh page, so that nothing comes from a cache.
    await page.reload();
    app.down(service);
    await slider.fill('0.5');
    await page.getByText(message).waitFor({ timeout: patient(20_000) });
    await slider.fill('0');
  }
  app.down(null);
});
