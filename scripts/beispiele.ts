/**
 * Erzeugt die Beispielpläne in `beispiele/`: je eine Plandatei und ein PDF (A3 mit Beiblatt).
 * Braucht Netz, sofern die Kacheln nicht schon in `referenz/kacheln/` liegen.
 *
 *   node scripts/beispiele.ts
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { checkPlan } from '../src/core/check.ts';
import { serializePlan } from '../src/core/file.ts';
import { countriesIn } from '../src/geo/borders.ts';
import { generatePlan } from '../src/geo/generate/index.ts';
import { DEFAULT_OPTIONS } from '../src/geo/generate/types.ts';
import { loadGeoData } from '../src/geo/load.ts';
import { planSources } from '../src/geo/sources.ts';
import { renderPdf } from '../src/render/pdf.ts';
import { buildPages } from '../src/render/tiling.ts';
import { cachedServices } from './node-services.ts';
import { REGIONS, type Region } from './referenzgegenden.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const output = `${root}beispiele/`;

const region = (id: string): Region => REGIONS.find((r) => r.id === id)!;
const examples: (Region & { home?: string })[] = [
  { id: 'deutschland', title: 'Deutschland', lat: 51.2, lon: 10.3, metersPerField: 38_000, cols: 32, rows: 24, home: 'Deutschland' },
  { ...region('nordsee'), id: 'nordseekueste' },
  region('schweiz'),
];

const atlas = JSON.parse(await readFile(`${root}node_modules/world-atlas/countries-10m.json`, 'utf8'));
const font = (path: string) => readFile(`${root}node_modules/@expo-google-fonts/fira-sans/${path}.ttf`);
const fonts = {
  medium: await font('500Medium/FiraSans_500Medium'),
  bold: await font('700Bold/FiraSans_700Bold'),
  italic: await font('400Regular_Italic/FiraSans_400Regular_Italic'),
};

await mkdir(output, { recursive: true });
for (const example of examples) {
  const countries = countriesIn(atlas, example);
  const homeland = countries.find((c) => c.name === example.home);
  if (example.home && !homeland) throw new Error(`Land nicht im Ausschnitt: ${example.home}`);
  const home = homeland ? [homeland.id] : null;
  const data = await loadGeoData(example, cachedServices(`${root}referenz/kacheln/`), { countries, home });
  const { plan: made, stats, notes } = generatePlan(
    { ...data, countries: home ? countries : [] },
    { ...DEFAULT_OPTIONS, home },
  );
  const plan = {
    ...made,
    title: example.title,
    geo: { lat: example.lat, lon: example.lon, metersPerField: example.metersPerField },
    sources: planSources(example, { elevation: true, borders: Boolean(home) }),
  };
  const pages = buildPages(plan, { paper: 'A3', fit: false, supplement: true });
  await writeFile(`${output}${example.id}.dampfross.json`, serializePlan(plan));
  await writeFile(`${output}${example.id}.pdf`, await renderPdf(pages, fonts, plan.title));
  console.log(
    `${example.title}: ${stats.towns} Orte, ${stats.numbers} Nummern, ${stats.ferries} Fähren, ${pages.length} Seiten`,
    [...notes, ...checkPlan(plan).map((f) => `${f.severity}: ${f.text}`)],
  );
}
