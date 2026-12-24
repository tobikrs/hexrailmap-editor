import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium, type Page } from 'playwright-core';
import { createServer } from 'vite';

/** Another browser of the same family via `CHROMIUM_PATH`, for example on GitHub. */
const CHROMIUM = process.env['CHROMIUM_PATH'] ?? '/usr/bin/chromium';
/** A time limit in milliseconds, stretched by `E2E_SLOWDOWN` on slow machines. Use it for every wait. */
export const patient = (ms: number): number => ms * Number(process.env['E2E_SLOWDOWN'] ?? 1);
/**
 * WebGL ohne Grafikkarte (SwiftShader), nötig für MapLibre. Die Seite selbst rastert die CPU
 * direkt; über SwiftShader dauert die große SVG-Karte ein Vielfaches.
 */
export const CHROMIUM_ARGS = [
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--disable-gpu-rasterization',
];

const root = fileURLToPath(new URL('../..', import.meta.url));
const screenshotDir = fileURLToPath(new URL('./screenshots/', import.meta.url));

export interface App {
  page: Page;
  url: string;
  /** Konsolenfehler und unbehandelte Ausnahmen seit dem Start. */
  errors: string[];
  /** Speichert `tests/e2e/screenshots/<name>.png` und gibt den Pfad zurück. */
  screenshot(name: string): Promise<string>;
  close(): Promise<void>;
}

/** Startet Vite auf einem freien Port und öffnet die App in Chromium. */
export async function startApp(viewport = { width: 1280, height: 800 }): Promise<App> {
  const cleanup: (() => Promise<void>)[] = [];
  const close = async () => {
    const results = await Promise.allSettled(cleanup.splice(0).reverse().map((end) => end()));
    const failed = results.find((r) => r.status === 'rejected');
    if (failed) throw failed.reason;
  };

  try {
    const server = await createServer({
      root,
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0 },
    });
    cleanup.push(() => server.close());
    await server.listen();
    const address = server.httpServer?.address();
    if (!address || typeof address === 'string') throw new Error('Vite-Server ohne Port');
    const url = `http://127.0.0.1:${address.port}/`;

    const browser = await chromium.launch({ executablePath: CHROMIUM, args: CHROMIUM_ARGS });
    cleanup.push(() => browser.close());
    const page = await browser.newPage({ viewport });
    // Fehlende Elemente schnell melden, nicht erst am Testende.
    page.setDefaultTimeout(patient(6_000));
    // Das erste Laden übersetzt die ganze App; auf einem ausgelasteten Rechner dauert das länger.
    page.setDefaultNavigationTimeout(patient(30_000));
    const errors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(url);

    return {
      page,
      url,
      errors,
      close,
      async screenshot(name) {
        await mkdir(screenshotDir, { recursive: true });
        const path = `${screenshotDir}${name}.png`;
        await page.screenshot({ path });
        return path;
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}

/** Alles wie beim ersten Besuch, ohne Sicherung im Browser. Die App ist danach noch nicht geöffnet. */
export async function firstVisit({ page, url }: App): Promise<void> {
  await page.goto('about:blank');
  await page.goto(url);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        localStorage.clear();
        const request = indexedDB.deleteDatabase('keyval-store');
        request.onsuccess = request.onerror = request.onblocked = () => resolve();
      }),
  );
  await page.goto('about:blank');
}
