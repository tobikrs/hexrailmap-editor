/**
 * Preview next to finished plan: measures the time per block, counts deviations and stores one image per
 * region in `referenz/` (ignored by Git). Missing tiles come from the network.
 *
 *   node scripts/vorschau.ts                       the regions of the tests
 *   node scripts/vorschau.ts schweiz --zahlen      one region, key figures only
 *   node scripts/vorschau.ts 51.2,10.3,38,22,34    latitude, longitude, km per field[, columns, rows]
 *   node scripts/vorschau.ts schweiz --heimat=Schweiz    with abroad, several countries separated by commas
 *   node scripts/vorschau.ts hamburg --huegel=50 --fluesse=200    amounts in percent
 */
import { mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { canCarryRiver, createPlan, isWater, planSize, type Plan } from '../src/core/plan.ts';
import { countriesIn } from '../src/geo/borders.ts';
import { DEFAULT_OPTIONS } from '../src/geo/generate/types.ts';
import { listedRivers } from '../src/geo/large-rivers.ts';
import { blockKey, blockOf, fieldUnder, indexInBlock } from '../src/geo/live/grid.ts';
import { CountryMap } from '../src/geo/live/countries.ts';
import { LiveMap, needs, type Block } from '../src/geo/live/live-map.ts';
import { finishPlan, loadPlanData, type PlanPart } from '../src/geo/live/plan.ts';
import { TileStore } from '../src/geo/live/tile-store.ts';
import { nominalKm } from '../src/geo/mercator.ts';
import { buildScene } from '../src/render/scene.ts';
import { shapesToSvg } from '../src/render/svg.ts';
import { cachedServices } from './node-services.ts';
import { previewAt, PREVIEWS, type PreviewRegion } from './referenzgegenden.ts';
import { allLands, countryId, partOf, previewBorders } from './vorschau-daten.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const output = `${root}referenz/`;
const wanted = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const regions = [
  ...PREVIEWS.filter((p) => wanted.length === 0 || wanted.includes(p.id)),
  ...wanted.flatMap((text) => {
    const [lat, lon, km, cols, rows] = text.split(',').map(Number);
    return km === undefined ? [] : [previewAt(`ort_${text}`, lat!, lon!, km, cols, rows)];
  }),
];
const services = cachedServices(`${output}kacheln/`);
const homeNames = process.argv.find((a) => a.startsWith('--heimat='))?.slice('--heimat='.length).split(',');
const home = homeNames?.map(countryId) ?? null;
const percent = (name: string) => Number(process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? 100) / 100;
const settings = { home, hillDensity: percent('huegel'), riverDensity: percent('fluesse') };
/** Part of the image name, so that the versions can be laid side by side. */
const variant = [...(homeNames ?? []), ...process.argv.filter((a) => /^--(huegel|fluesse)=/.test(a)).map((a) => a.slice(2).replace('=', ''))];
const at = (list: readonly number[], q: number) => list.toSorted((a, b) => a - b)[Math.floor(q * (list.length - 1))]!;

const missingIn = (known: ReadonlySet<string>, edges: ReadonlySet<string>) => [...edges].filter((e) => !known.has(e)).length;

/** The preview as a plan without places, so that it is drawn the same way. */
function previewPlan({ corner, cols, rows }: PreviewRegion, part: PlanPart, blocks: ReadonlyMap<string, Block>): Plan {
  const terrain = part.hills.map((_, f) => {
    const under = fieldUnder(corner, f % cols, Math.floor(f / cols));
    return blocks.get(blockKey(blockOf(under)))!.terrain[indexInBlock(under)]!;
  });
  const plan: Plan = { ...createPlan(cols, rows), terrain, borders: previewBorders(corner, cols, rows, blocks) };
  return { ...plan, geo: part.frame, rivers: new Set(part.rivers.filter((edge) => canCarryRiver(plan, edge))) };
}

/** Computes the same blocks on fresh maps once all tiles have been read. */
async function timePerBlock({ lattice }: PreviewRegion, blocks: readonly Block[]): Promise<number[]> {
  let wake = () => {};
  const store = new TileStore(services, () => wake());
  const sources = { lands: needs(lattice).lands ? allLands() : null, rivers: await listedRivers() };
  const first = new LiveMap(lattice, store, sources);
  first.setDensity(settings);
  while (blocks.filter((b) => !first.block(b)).length > 0) await new Promise<void>((resolve) => (wake = resolve));
  const times: number[] = [];
  for (let run = 0; run < 4; run++) {
    const map = new LiveMap(lattice, store, sources);
    map.setDensity(settings);
    const homeland = home && { home, countries: new CountryMap(lattice, allLands()) };
    for (const b of blocks) {
      const start = performance.now();
      map.block(b, homeland);
      // The first pass only warms up.
      if (run > 0) times.push(performance.now() - start);
    }
  }
  return times;
}

const pages: { id: string; plans: [Plan, Plan] }[] = [];
await mkdir(output, { recursive: true });
for (const region of regions) {
  const { id, lattice, corner, cols, rows } = region;
  const { part, blocks, state } = await partOf(lattice, corner, cols, rows, services, settings);
  const data = await loadPlanData(part.frame, services, { countries: countriesIn(allLands(), part.frame), home });
  const { plan, stats, notes } = finishPlan(data, { ...DEFAULT_OPTIONS, ...settings }, part, allLands());
  const live = previewPlan(region, part, blocks);
  const differ = (pick: (a: string, b: string) => boolean) => plan.terrain.filter((t, f) => t !== live.terrain[f] && pick(t, live.terrain[f]!)).length;
  const wet = (t: string) => isWater(t as Plan['terrain'][number]);
  const times = await timePerBlock(region, [...blocks.values()]);
  const share = (n: number) => `${n} (${((100 * n) / plan.terrain.length).toFixed(1)} %)`;
  console.log(
    [
      `\n${id}, ${nominalKm(lattice.worldPerMm).toFixed(1)} km je Feld, ${cols} × ${rows}`,
      `  ${blocks.size} Blöcke: Median ${at(times, 0.5).toFixed(1)} ms, 90 % unter ${at(times, 0.9).toFixed(1)} ms, höchstens ${at(times, 1).toFixed(0)} ms`,
      `  ${state.tiles.files} Dateien, ${(state.tiles.bytes / 1e6).toFixed(1)} MB für die Vorschau`,
      `  Anders im fertigen Plan: Wasser ${share(differ((a, b) => wet(a) || wet(b)))}, Hügel ${share(differ((a, b) => !wet(a) && !wet(b)))}`,
      `  Flusskanten ${plan.rivers.size}: neu ${missingIn(live.rivers, plan.rivers)}, weg ${missingIn(plan.rivers, live.rivers)}`,
      ...(home ? [`  Grenzkanten ${plan.borders.size}: neu ${missingIn(live.borders, plan.borders)}, weg ${missingIn(plan.borders, live.borders)}`] : []),
      `  Orte ${stats.towns}, Nummern ${stats.numbers}, Sonderziele ${stats.specials}, Fähren ${stats.ferries}${notes.map((n) => `\n  Hinweis: ${n}`).join('')}`,
    ].join('\n'),
  );
  pages.push({ id, plans: [live, { ...plan, geo: part.frame }] });
}

if (!process.argv.includes('--zahlen')) {
  const fonts = [['500Medium/FiraSans_500Medium', 500, 'normal'], ['700Bold/FiraSans_700Bold', 700, 'normal'], ['400Regular_Italic/FiraSans_400Regular_Italic', 400, 'italic']] as const;
  const faces = await Promise.all(
    fonts.map(async ([file, weight, style]) => {
      const bytes = await readFile(`${root}node_modules/@expo-google-fonts/fira-sans/${file}.ttf`);
      return `@font-face{font-family:'Fira Sans';font-weight:${weight};font-style:${style};src:url(data:font/ttf;base64,${bytes.toString('base64')})}`;
    }),
  );
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  try {
    for (const { id, plans } of pages) {
      const { width, height } = planSize(plans[0]);
      const pixels = Math.min(960, Math.round((1100 * width) / height));
      const page = await browser.newPage({ viewport: { width: 2 * pixels + 24, height: Math.ceil((pixels * height) / width) + 40 } });
      const half = (title: string, plan: Plan) =>
        `<figure><figcaption>${title}</figcaption><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${pixels}">${shapesToSvg(buildScene(plan))}</svg></figure>`;
      await page.setContent(
        `<style>${faces.join('')}body{margin:0;display:flex;gap:24px;background:#fff;font-family:'Fira Sans'}figure{margin:0}figcaption{font-weight:700;font-size:22px;padding:6px 4px}</style>${half('Vorschau', plans[0])}${half('Fertiger Plan', plans[1])}`,
      );
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${output}vorschau-${[id, ...variant].join('-')}.png` });
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
