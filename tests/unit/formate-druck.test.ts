import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { addFerry, addPlace, setRivers } from '../../src/core/commands.ts';
import { FORMATS, formatFor, formatName } from '../../src/core/formats.ts';
import { edgeBetween, fieldVertices } from '../../src/core/hex.ts';
import { createPlan, type Plan, type Terrain } from '../../src/core/plan.ts';
import { renderPdf, type FontFiles } from '../../src/render/pdf.ts';
import { buildCanvas } from '../../src/render/sheet.ts';
import {
  buildPages,
  layoutPages,
  pageCount,
  PAPER_SIZES,
  singleSheetBeyondA3,
  tiles,
  type Paper,
  type PrintOptions,
} from '../../src/render/tiling.ts';

const folder = mkdtempSync(join(tmpdir(), 'dampfross-formats-'));
const font = (path: string) =>
  readFileSync(new URL(`../../node_modules/@expo-google-fonts/fira-sans/${path}.ttf`, import.meta.url));
const fonts: FontFiles = {
  medium: font('500Medium/FiraSans_500Medium'),
  bold: font('700Bold/FiraSans_700Bold'),
  italic: font('400Regular_Italic/FiraSans_400Regular_Italic'),
};

/** A plan with every legend entry and long source lines. */
function busy(cols: number, rows: number): Plan {
  const terrain = createPlan(cols, rows).terrain.slice() as Terrain[];
  terrain[cols + 2] = 'sea';
  terrain[cols + 3] = 'sea';
  terrain[2 * cols + 6] = 'lake';
  terrain[2 * cols + 8] = 'hill';
  const [a, b] = fieldVertices(8, 8);
  const placed = [
    addPlace('1,1', 'town', 'Emden'),
    addPlace('4,1', 'town', 'Celle'),
    addPlace('6,4', 'special', 'Kiel'),
    addPlace('9,4', 'dot', 'Norden'),
    addFerry('1,1', '4,1'),
    setRivers([edgeBetween(a!, b!)], true),
  ].reduce((plan, command) => command.apply(plan), { ...createPlan(cols, rows), terrain } as Plan);
  return {
    ...placed,
    borders: new Set(placed.rivers),
    title: 'Ein außerordentlich langer Titel für einen Spielplan an der Nordsee',
    sources: [
      '© OpenStreetMap-Mitwirkende (ODbL)',
      'OpenFreeMap, OpenMapTiles',
      'Höhen: Terrain Tiles auf AWS (Mapzen, USGS, NASA, EU-DEM Copernicus)',
      'Ländergrenzen: Natural Earth, faktischer Stand',
    ],
  };
}

async function pdf(name: string, plan: Plan, options: PrintOptions): Promise<string> {
  const file = join(folder, `${name}.pdf`);
  writeFileSync(file, await renderPdf(buildPages(plan, options), fonts, plan.title));
  return file;
}

interface Raster {
  width: number;
  height: number;
  data: Uint8Array;
}
function raster(file: string, page: number, density: number): Raster {
  const out = execFileSync(
    'pdftoppm',
    ['-gray', '-r', String(density * 25.4), '-f', String(page), '-l', String(page), file],
    { maxBuffer: 1 << 28 },
  );
  const head = /^P5\s+(\d+)\s+(\d+)\s+255\s/.exec(out.subarray(0, 40).toString('latin1'))!;
  return { width: Number(head[1]), height: Number(head[2]), data: out.subarray(head[0].length) };
}

const pageSizes = (file: string) =>
  [...execFileSync('pdfinfo', ['-l', '99', file], { encoding: 'utf8' }).matchAll(/size:\s+([\d.]+) x ([\d.]+)/g)].map(
    (m) => [m[1], m[2]].map((points) => (Number(points) / 72) * 25.4),
  );

describe.each(FORMATS)('$paper, portrait $portrait', (format) => {
  const { paper, portrait, cols, rows, margin } = format;
  const name = formatName(format).replace(' ', '-');
  const [short, long] = PAPER_SIZES[paper];
  const size = portrait ? [short, long] : [long, short];

  test('fits one sheet in original size with full legend and long sources', async () => {
    const plan = busy(cols, rows);
    const layout = layoutPages(plan, { paper, fit: false });
    expect([pageCount(layout), layout.scale, layout.pageWidth, layout.pageHeight]).toEqual([1, 1, ...size]);
    const file = await pdf(name, plan, { paper, fit: false });
    expect(pageSizes(file)).toEqual([size.map((side) => expect.closeTo(side, 2))]);

    // Nothing is drawn within the border of the format.
    const density = 2;
    const image = raster(file, 1, density);
    let [left, top, right, bottom] = [image.width, image.height, 0, 0];
    for (let y = 0; y < image.height; y++) {
      for (let x = 0; x < image.width; x++) {
        if (image.data[y * image.width + x]! >= 250) continue;
        [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
      }
    }
    for (const gap of [left, top, image.width - 1 - right, image.height - 1 - bottom]) {
      expect(gap / density).toBeGreaterThanOrEqual(margin - 0.6);
    }
  });

  test('fields measure 12.0 mm in the PDF', async () => {
    const plan = createPlan(cols, rows);
    const image = raster(await pdf(`${name}-blank`, plan, { paper, fit: false }), 1, 10);
    // Just above the coordinates of the first field, where only upright edges cross.
    const canvas = buildCanvas(plan);
    const y = Math.round(((size[1]! - canvas.height) / 2 + 0.8 + 6.93 - 2) * 10);
    const lines: number[] = [];
    for (let x = 1; x < image.width; x++) {
      const dark = (at: number) => image.data[y * image.width + at]! < 225;
      if (dark(x) && !dark(x - 1)) lines.push(x / 10);
    }
    // Frame and first edge coincide; after them every line is one field further.
    const inner = lines.slice(1, cols);
    expect((inner.at(-1)! - inner[0]!) / (inner.length - 1)).toBeCloseTo(12, 1);
  });
});

/** Every tile of the pages, compared pixel by pixel with the plan on one big sheet. */
async function assembles(name: string, plan: Plan, whole: Paper, parts: Paper, sheets: number) {
  const density = 4;
  const one = layoutPages(plan, { paper: whole, fit: false });
  const layout = layoutPages(plan, { paper: parts, fit: false });
  expect([pageCount(one), pageCount(layout)]).toEqual([1, sheets]);
  const full = raster(await pdf(`${name}-whole`, plan, { paper: whole, fit: false }), 1, density);
  const file = await pdf(`${name}-parts`, plan, { paper: parts, fit: false });
  const cut = tiles(layout);
  // Without a gap: the tiles reach both far sides of the canvas and overlap their neighbours.
  expect(cut.at(-1)!.x + cut.at(-1)!.width).toBeCloseTo(one.width);
  expect(cut.at(-1)!.y + cut.at(-1)!.height).toBeCloseTo(one.height);
  cut.forEach((tile, i) => {
    const part = raster(file, i + 1, density);
    const at = (image: Raster, px: number, py: number) =>
      image.data[Math.floor(py * density) * image.width + Math.floor(px * density)]!;
    const from = [(layout.pageWidth - tile.width) / 2, (layout.pageHeight - tile.height) / 2] as const;
    const to = [(one.pageWidth - one.width) / 2, (one.pageHeight - one.height) / 2] as const;
    const difference = (shift: number): number => {
      let [sum, count] = [0, 0];
      for (let y = 1; y < tile.height - 1; y += 2 / density) {
        for (let x = 1; x < tile.width - 2; x += 2 / density) {
          sum += Math.abs(at(full, to[0] + tile.x + x + shift, to[1] + tile.y + y) - at(part, from[0] + x, from[1] + y));
          count++;
        }
      }
      return sum / count;
    };
    const exact = Math.min(...[-0.25, 0, 0.25].map(difference));
    expect(exact).toBeLessThan(6);
    expect(difference(1)).toBeGreaterThan(2 * exact);
  });
}

test('an A2 plan from three A3 sheets is the whole plan again', async () => {
  const f = formatFor('A2', false);
  await assembles('a2', busy(f.cols, f.rows), 'A2', 'A3', 3);
});

test('an A3 portrait plan from A4 sheets is the whole plan again', async () => {
  const f = formatFor('A3', true);
  const plan = busy(f.cols, f.rows);
  await assembles('a3-portrait', plan, 'A3', 'A4', pageCount(layoutPages(plan, { paper: 'A4', fit: false })));
});

test('sheets glued below each other name the page that goes on top', () => {
  const plan = createPlan(22, 34);
  const layout = layoutPages(plan, { paper: 'A4', fit: false });
  expect(layout.rows).toBeGreaterThan(1);
  const pages = buildPages(plan, { paper: 'A4', fit: false });
  const texts = (i: number) => pages[i]!.shapes.flatMap((s) => (s.type === 'text' ? [s.text] : []));
  for (let i = 0; i < pages.length - layout.columns; i++) {
    expect(texts(i)).toContain(`Klebekante für Seite ${i + 1 + layout.columns}`);
  }
  expect(texts(pages.length - 1).some((t) => t.startsWith('Klebekante'))).toBe(false);
});

test('offers the smallest sheet beyond A3 only where one is needed and big enough', () => {
  const offered = FORMATS.map((f) => singleSheetBeyondA3(createPlan(f.cols, f.rows)));
  expect(offered).toEqual([null, null, 'A2', 'A2', 'A1', 'A1']);
  expect(singleSheetBeyondA3(createPlan(50, 36))).toBe('A1');
  expect(singleSheetBeyondA3(createPlan(120, 80))).toBeNull();
});
