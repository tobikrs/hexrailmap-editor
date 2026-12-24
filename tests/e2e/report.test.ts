/**
 * Version, source code and reports. GitHub is never really opened: every request there is answered here and
 * counted.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import type { Locator } from 'playwright-core';
import { firstVisit, patient, startApp, type App } from './helper.ts';
import { mockServices, unexpected, type MapApp } from './map-mode-helper.ts';

vi.setConfig({ testTimeout: patient(90_000), hookTimeout: patient(90_000) });

const REPOSITORY = 'https://github.com/tobikrs/hexrailmap-editor';
const ROOT = new URL('../..', import.meta.url).pathname;
const { version } = JSON.parse(readFileSync(`${ROOT}package.json`, 'utf8')) as { version: string };
const head = execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const GERMANY = `${ROOT}beispiele/deutschland.dampfross.json`;

/** Every request to GitHub ends here, also from a new tab. */
async function fence(app: App): Promise<string[]> {
  const asked: string[] = [];
  await app.page.context().route(/^https?:\/\/([^/]*\.)?github(\.com|\.io|usercontent\.com)\//, (route) => {
    asked.push(route.request().url());
    return route.fulfill({ contentType: 'text/html', body: '<title>abgefangen</title>' });
  });
  return asked;
}

async function start(): Promise<{ app: MapApp; asked: string[] }> {
  const app = await startApp({ width: 1280, height: 720 });
  const asked = await fence(app);
  const down = await mockServices(app);
  await firstVisit(app);
  await app.page.goto(app.url);
  return { app: { ...app, down }, asked };
}

let app: MapApp;
let asked: string[];
beforeAll(async () => {
  ({ app, asked } = await start());
});
afterAll(async () => {
  // Failed services and the refused font of the print test are in the console.
  expect(unexpected(app).filter((e) => !/Failed to fetch|AJAXError|ERR_|kaputt/.test(e))).toEqual([]);
  await app?.close();
});

const dialog = (name: string): Locator => app.page.getByRole('dialog', { name });
const window_ = () => dialog('Fehler oder Wunsch melden');
const go = () => window_().getByRole('link', { name: 'Weiter zu GitHub' });

/** The decoded values that the link carries. */
async function carried(): Promise<Record<string, string>> {
  return Object.fromEntries(new URL((await go().getAttribute('href'))!).searchParams);
}

/** For the pictures: once the dialog has arrived. */
const arrived = (element: Locator) =>
  element.evaluate((node) => Promise.all(node.getAnimations().map((animation) => animation.finished)));

async function shut(name: string): Promise<void> {
  await dialog(name).getByRole('button', { name: 'Schließen', exact: true }).click();
  await dialog(name).waitFor({ state: 'detached' });
}

async function narrow(name: string): Promise<void> {
  await app.page.setViewportSize({ width: 390, height: 780 });
  await app.screenshot(name);
  await app.page.setViewportSize({ width: 1280, height: 720 });
}

test('help shows the development state and leads into the report window, without asking GitHub', async () => {
  const { page } = app;
  await page.getByRole('button', { name: /^Leerer Plan/ }).click();
  await page.getByRole('button', { name: 'Tastenkürzel' }).click();
  const help = dialog('Tastenkürzel');
  await help.getByTestId('version').getByText('Entwicklungsstand').waitFor();
  expect(await help.getByRole('link', { name: 'Änderungen in dieser Version' }).count()).toBe(0);
  await arrived(help);
  await app.screenshot('melden-hilfe');
  await narrow('melden-hilfe-schmal');

  await help.getByRole('button', { name: 'Fehler oder Wunsch melden' }).click();
  await window_().waitFor();
  expect(await window_().innerText()).toMatch(/öffentlich[\s\S]*kostenloses GitHub-Konto/);
  const bug = await carried();
  expect(Object.keys(bug)).toEqual(['template', 'version', 'browser', 'plan']);
  expect(bug).toMatchObject({ template: 'bug_report.yml', version: `development ${head.slice(0, 7)}` });
  expect(bug['plan']).toMatch(/^\d+ x \d+ fields, 0 places$/);
  // What the window lists is what the link carries.
  const listed = await window_().getByTestId('angaben').locator('dd').allInnerTexts();
  expect(listed).toEqual([bug['version'], bug['browser'], bug['plan']]);
  // A plan without map reference has no excerpt to offer.
  expect(await window_().getByRole('checkbox').count()).toBe(0);

  await window_().getByRole('radio', { name: 'Einen Wunsch' }).check();
  expect(await carried()).toEqual({ template: 'feature_request.yml', version: bug['version'] });
  await shut('Fehler oder Wunsch melden');
  await shut('Tastenkürzel');
  expect(asked).toEqual([]);
});

test('the about page names version, source of exactly this commit and the privacy of reports', async () => {
  const { page } = app;
  await page.goto(`${app.url}?seite=ueber`);
  const about = dialog('Über, Quellen, Datenschutz');
  await about.getByTestId('version').getByText('Entwicklungsstand').waitFor();
  expect(await about.getByRole('link', { name: 'Quelltext auf GitHub' }).getAttribute('href')).toBe(`${REPOSITORY}/tree/${head}`);
  await about.getByRole('button', { name: 'Fehler oder Wunsch melden' }).waitFor();
  await arrived(about);
  await app.screenshot('melden-ueber');
  await narrow('melden-ueber-schmal');
  const row = about.getByRole('listitem').filter({ hasText: 'GitHub (Meldungen)' });
  expect(await row.innerText()).toMatch(/IP-Adresse[\s\S]*öffentlich[\s\S]*GitHub-Namen/);
  await shut('Über, Quellen, Datenschutz');
  await page.goto(app.url);
  expect(asked).toEqual([]);
});

test('a file that does not open: the report names neither file nor title nor places', async () => {
  const { page } = app;
  const broken = readFileSync(`${ROOT}tests/fixtures/beispiel.dampfross.json`, 'utf8')
    .replace(/"title": "[^"]*"/, '"title": "Geheimtitel Ölberg"')
    .replace(/"name":"[^"]*"/, '"name":"Verstecktal an der Müritz"')
    // A number that the dice do not have: the message then names the place.
    .replace(/"numbers":\[\d+/, '"numbers":[99');
  await page.getByTestId('datei').setInputFiles({
    name: 'Jürgens Urlaubsplan.dampfross.json',
    mimeType: 'application/json',
    buffer: Buffer.from(broken),
  });
  const message = page.getByRole('alert');
  await message.getByText(/lässt sich nicht öffnen.*Verstecktal/).waitFor();
  await app.screenshot('melden-fehlermeldung');
  await narrow('melden-fehlermeldung-schmal');
  await message.getByRole('button', { name: 'Fehler oder Wunsch melden' }).click();
  await window_().waitFor();
  expect(await window_().getByRole('radio').count()).toBe(0);
  const { error } = await carried();
  expect(error).toContain('lässt sich nicht öffnen');
  expect(error).toContain('PlanFileError');
  const said = decodeURIComponent((await go().getAttribute('href'))!).replaceAll('+', ' ');
  for (const secret of ['Geheim', 'Ölberg', 'Versteck', 'Müritz', 'Jürgen', 'Urlaub']) expect(said).not.toContain(secret);
  await arrived(window_());
  await app.screenshot('melden-fenster');
  await narrow('melden-fenster-schmal');
  await shut('Fehler oder Wunsch melden');
  await message.getByRole('button', { name: 'Meldung schließen' }).click();
  expect(asked).toEqual([]);
});

test('the excerpt only goes along with the tick, and GitHub is only asked by the click', async () => {
  const { page } = app;
  await page.getByTestId('datei').setInputFiles(GERMANY);
  await page.getByText('„deutschland.dampfross.json“ geöffnet.').waitFor();
  await page.getByRole('button', { name: 'Tastenkürzel' }).click();
  await dialog('Tastenkürzel').getByRole('button', { name: 'Fehler oder Wunsch melden' }).click();
  const tick = window_().getByRole('checkbox', { name: 'Kartenausschnitt mitschicken' });
  expect(await tick.isChecked()).toBe(false);
  expect(Object.keys(await carried())).not.toContain('excerpt');
  await tick.check();
  expect((await carried())['excerpt']).toMatch(/^lat -?\d+\.\d{5}, lon -?\d+\.\d{5}, \d+ m per field, \d+ x \d+ fields$/);
  await arrived(window_());
  await app.screenshot('melden-ausschnitt');
  await tick.uncheck();
  expect(Object.keys(await carried())).not.toContain('excerpt');
  const href = (await go().getAttribute('href'))!;
  expect(asked).toEqual([]);

  const [tab] = await Promise.all([page.context().waitForEvent('page', { timeout: patient(20_000) }), go().click()]);
  await tab.waitForLoadState();
  expect(await tab.title()).toBe('abgefangen');
  expect(asked[0]).toBe(href);
  await tab.close();
  asked.length = 0;
  await shut('Fehler oder Wunsch melden');
  await shut('Tastenkürzel');
});

test('a print that fails can be reported', async () => {
  const { page } = app;
  await page.context().route(/\.ttf/, (route) => route.abort());
  await page.getByRole('button', { name: 'Drucken' }).click();
  const print = dialog('Drucken und exportieren');
  await print.getByRole('button', { name: 'PDF speichern' }).click();
  await print.getByRole('alert').getByText('Die Datei ließ sich nicht erzeugen.').waitFor({ timeout: patient(20_000) });
  await app.screenshot('melden-druck');
  await print.getByRole('button', { name: 'Fehler oder Wunsch melden' }).click();
  await window_().waitFor();
  expect((await carried())['error']).toMatch(/Die Datei ließ sich nicht erzeugen\.[\s\S]*TypeError/);
  await shut('Fehler oder Wunsch melden');
  await shut('Drucken und exportieren');
  await page.context().unroute(/\.ttf/);
  expect(asked).toEqual([]);
});

test('a silent map service offers no report, neither in map mode nor behind the plan', async () => {
  const { page } = app;
  await page.reload();
  app.down(/openfreemap|amazonaws|photon/);
  await page.getByRole('button', { name: /^(Echte Landschaft|Ausschnitt ändern)$/ }).click();
  const mode = page.getByTestId('kartenmodus');
  await page.locator('[data-testid=kartenmodus][data-state=error]').waitFor({ timeout: patient(30_000) });
  await page.getByLabel('Ort suchen').fill('Geheimdorf');
  await page.getByLabel('Ort suchen').press('Enter');
  await mode.getByRole('alert').getByText(/Die Ortssuche antwortet nicht/).waitFor({ timeout: patient(20_000) });
  expect(await mode.getByRole('button', { name: 'Fehler oder Wunsch melden' }).count()).toBe(0);
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await mode.waitFor({ state: 'detached' });
  app.down(null);
});

test('a fault of the generator can be reported and asks for the excerpt, without search word and places', async () => {
  const { page } = app;
  await page.reload();
  // The computation itself does not start: a fault of the app, no service is silent.
  await page.context().route(/ui\/plan-worker/, (route) =>
    route.fulfill({ contentType: 'text/javascript', body: 'throw new Error("kaputt");' }),
  );
  await page.getByRole('button', { name: /^(Echte Landschaft|Ausschnitt ändern)$/ }).click();
  const mode = page.getByTestId('kartenmodus');
  await page.locator('[data-testid=kartenmodus][data-state=error]').waitFor({ timeout: patient(30_000) });
  await mode.getByTestId('kartenstatus').getByRole('button', { name: 'Fehler oder Wunsch melden' }).click();
  await window_().waitFor();
  expect((await carried())['error']).toContain('Die Berechnung ließ sich nicht starten.');
  await window_().getByText(/Für einen Fehler im Generator hilft der Kartenausschnitt/).waitFor();
  expect(Object.keys(await carried())).not.toContain('excerpt');
  await window_().getByRole('checkbox').check();
  expect((await carried())['excerpt']).toContain('m per field');
  await arrived(window_());
  await app.screenshot('melden-generator-fenster');
  await shut('Fehler oder Wunsch melden');
  // The fault stays on screen, with its way to report it.
  expect(await mode.getAttribute('data-state')).toBe('error');
  await app.screenshot('melden-generator');
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await mode.waitFor({ state: 'detached' });
  await page.context().unroute(/ui\/plan-worker/);
  expect(asked).toEqual([]);
});

test('a release names its number and links to its tag', async () => {
  process.env['VITE_RELEASE'] = '1';
  const own = await start();
  try {
    await own.app.page.goto(`${own.app.url}?seite=ueber`);
    const about = own.app.page.getByRole('dialog', { name: 'Über, Quellen, Datenschutz' });
    await about.getByTestId('version').getByText(`Version ${version}`).waitFor();
    expect(await about.getByRole('link', { name: 'Änderungen in dieser Version' }).getAttribute('href')).toBe(
      `${REPOSITORY}/releases/tag/v${version}`,
    );
    expect(await about.getByRole('link', { name: 'Quelltext auf GitHub' }).getAttribute('href')).toBe(`${REPOSITORY}/tree/v${version}`);
    await arrived(about);
    await own.app.screenshot('melden-release');
    expect(own.asked).toEqual([]);
  } finally {
    await own.app.close();
    delete process.env['VITE_RELEASE'];
  }
});
