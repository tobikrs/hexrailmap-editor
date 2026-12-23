/**
 * Erzeugt die fünf Referenzpläne, gibt Kennzahlen aus und legt je Gegend den Plan neben der echten
 * Karte in `referenz/` ab (von Git ignoriert).
 *
 *   node scripts/referenz.ts                  alle Gegenden
 *   node scripts/referenz.ts israel --zahlen  eine Gegend, nur Kennzahlen
 *   node scripts/referenz.ts 55.6,11.3,9000   beliebiger Ausschnitt: Breite, Länge, Meter je Feld[, Spalten, Zeilen]
 *   node scripts/referenz.ts --neu           Zwischenspeicher umgehen und Ladezeit messen
 */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { serializePlan } from '../src/core/file.ts';
import { placeLabel, planSize } from '../src/core/plan.ts';
import { countriesIn } from '../src/geo/borders.ts';
import { generatePlan } from '../src/geo/generate/index.ts';
import { DEFAULT_OPTIONS } from '../src/geo/generate/types.ts';
import { loadGeoData, tileZoom } from '../src/geo/load.ts';
import { frameRect } from '../src/geo/mercator.ts';
import { planSources } from '../src/geo/sources.ts';
import { buildScene } from '../src/render/scene.ts';
import { shapesToSvg } from '../src/render/svg.ts';
import { cachedServices } from './node-services.ts';
import { REGIONS, type Region } from './referenzgegenden.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const output = `${root}referenz/`;
const flags = process.argv.slice(2).filter((a) => a.startsWith('--'));
const wanted = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const custom = wanted.flatMap((text): Region[] => {
  const [lat, lon, metersPerField, cols = 32, rows = 24] = text.split(',').map(Number);
  if (metersPerField === undefined) return [];
  return [{ id: `ort_${text}`, title: text, lat: lat!, lon: lon!, metersPerField, cols, rows }];
});
const regions = [...REGIONS.filter((r) => wanted.length === 0 || wanted.includes(r.id)), ...custom];

const atlas = JSON.parse(await readFile(`${root}node_modules/world-atlas/countries-10m.json`, 'utf8'));
await mkdir(output, { recursive: true });
const cache = flags.includes('--neu') ? `${output}frisch/` : `${output}kacheln/`;
if (flags.includes('--neu')) await rm(cache, { recursive: true, force: true });

const percent = (value: number) => `${Math.round(value * 100)} %`;
const pages: { id: string; svg: string; rect: ReturnType<typeof frameRect> }[] = [];
for (const region of regions) {
  const begin = performance.now();
  const data = await loadGeoData(region, cachedServices(cache), { countries: countriesIn(atlas, region) });
  const loaded = performance.now();
  const { plan: raw, stats, notes } = generatePlan(data, DEFAULT_OPTIONS);
  const finished = performance.now();
  const plan = {
    ...raw,
    title: region.title,
    sources: planSources(region, { elevation: true, borders: false }),
    geo: { lat: region.lat, lon: region.lon, metersPerField: region.metersPerField },
  };
  console.log(
    [
      `\n${region.title} (Zoom ${tileZoom(region)}, laden ${Math.round(loaded - begin)} ms, rechnen ${Math.round(finished - loaded)} ms)`,
      `  Land ${stats.landFields}, Wasser ${stats.waterFields}; Küste stimmt ${percent(stats.coastMatch)}, Wasserfelder ${percent(stats.waterMatch)}`,
      `  Hügel ${percent(stats.hillShare)} in ${stats.hillGroups} Gruppen, größte ${stats.largestHillGroup}`,
      `  Flüsse ${stats.rivers.length} (${stats.riverEdges} Kanten), Mündungen ${stats.mouths.reached}/${stats.mouths.expected}${stats.mouths.missed.length ? ` (fehlt: ${stats.mouths.missed.join(', ')})` : ''}: ${stats.rivers.join(', ')}`,
      `  Orte ${stats.towns}, Nummern ${stats.numbers}, mehrfach: ${
        plan.places
          .filter((p) => p.numbers.length > 1)
          .map((p) => `${p.name} ${placeLabel(p)}`)
          .join(', ') || 'keine'
      }`,
      `  Sonderziele ${stats.specials}, Fähren ${stats.ferries}, unerreichbar ${stats.unreachable}`,
      `  ${plan.places.map((p) => p.name + (p.kind === 'special' ? '*' : '')).join(', ')}`,
      `  Länder: ${data.countries.map((c) => c.name).join(', ')}`,
      ...notes.map((n) => `  Hinweis: ${n}`),
    ].join('\n'),
  );
  await writeFile(`${output}${region.id}.dampfross.json`, serializePlan(plan));
  const { width, height } = planSize(plan);
  pages.push({
    id: region.id,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${shapesToSvg(buildScene(plan))}</svg>`,
    rect: frameRect(region),
  });
}

if (!flags.includes('--zahlen')) {
  const server = await createServer({ root, logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  const address = server.httpServer!.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const browser = await chromium.launch({
    executablePath: '/usr/bin/chromium',
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-rasterization'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1928, height: 623 } });
    page.on('pageerror', (error) => console.error(error.message));
    await page.goto(`http://127.0.0.1:${port}/scripts/referenz.html`);
    await page.waitForFunction('window.ready');
    for (const { id, svg, rect } of pages) {
      await page.evaluate(
        ([s, r]) => (window as unknown as { show(s: string, r: object): Promise<void> }).show(s, r),
        [svg, rect] as const,
      );
      await page.screenshot({ path: `${output}${id}.png` });
    }
  } finally {
    await browser.close();
    await server.close();
  }
}
