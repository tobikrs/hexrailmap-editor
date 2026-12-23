import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, test } from 'vitest';
import { parsePlan } from '../../src/core/file.ts';
import { createPlan, type Plan } from '../../src/core/plan.ts';
import { renderPdf, type FontFiles } from '../../src/render/pdf.ts';
import { buildCanvas, wrap } from '../../src/render/sheet.ts';
import { textWidth } from '../../src/render/shapes.ts';
import {
  buildPages,
  layoutPages,
  OVERLAP,
  pageCount,
  tiles,
  type PrintOptions,
} from '../../src/render/tiling.ts';

const plan = parsePlan(
  readFileSync(new URL('../fixtures/beispiel.dampfross.json', import.meta.url), 'utf8'),
);
const folder = mkdtempSync(join(tmpdir(), 'dampfross-'));
const font = (path: string) =>
  readFileSync(new URL(`../../node_modules/@expo-google-fonts/fira-sans/${path}.ttf`, import.meta.url));
const fonts: FontFiles = {
  medium: font('500Medium/FiraSans_500Medium'),
  bold: font('700Bold/FiraSans_700Bold'),
  italic: font('400Regular_Italic/FiraSans_400Regular_Italic'),
};

async function pdf(name: string, source: Plan, options: PrintOptions): Promise<string> {
  const file = join(folder, `${name}.pdf`);
  writeFileSync(file, await renderPdf(buildPages(source, options), fonts, source.title));
  return file;
}
const tool = (command: string, ...args: string[]) => execFileSync(command, args, { encoding: 'utf8' });

interface Raster {
  width: number;
  height: number;
  data: Uint8Array;
}
/** Graustufenbild einer Seite mit `density` Bildpunkten je Millimeter. */
function raster(file: string, page: number, density: number): Raster {
  const dpi = String(density * 25.4);
  const out = execFileSync(
    'pdftoppm',
    ['-gray', '-r', dpi, '-f', String(page), '-l', String(page), file],
    { maxBuffer: 1 << 28 },
  );
  const head = /^P5\s+(\d+)\s+(\d+)\s+255\s/.exec(out.subarray(0, 40).toString('latin1'))!;
  return { width: Number(head[1]), height: Number(head[2]), data: out.subarray(head[0].length) };
}

describe('Aufteilung', () => {
  test('Standardplan: 1 × A3, 3 × A4, verkleinert 2 × A4', () => {
    const count = (options: PrintOptions) => pageCount(layoutPages(plan, options));
    expect(count({ paper: 'A3', fit: false })).toBe(1);
    expect(count({ paper: 'A4', fit: false })).toBe(3);
    const small = layoutPages(plan, { paper: 'A4', fit: true });
    expect(pageCount(small)).toBe(2);
    expect(small.scale * 12).toBeGreaterThan(11);
  });

  test.each([
    [8, 8],
    [32, 24],
    [50, 36],
    [120, 80],
    [120, 5],
    [5, 80],
  ])('Plan %i × %i: Blätter decken alles ab und halten den Rand ein', (cols, rows) => {
    for (const paper of ['A3', 'A4'] as const) {
      for (const fit of [false, true]) {
        const layout = layoutPages(createPlan(cols, rows), { paper, fit });
        const parts = tiles(layout);
        const last = parts.at(-1)!;
        expect(last.x + last.width).toBeCloseTo(layout.width);
        expect(last.y + last.height).toBeCloseTo(layout.height);
        expect(last.width).toBeLessThanOrEqual(layout.pageWidth - 20 + 1e-6);
        expect(last.height).toBeLessThanOrEqual(layout.pageHeight - 20 + 1e-6);
        if (layout.columns > 1) expect(parts[0]!.width - parts[1]!.x).toBeCloseTo(OVERLAP);
        if (fit) expect(pageCount(layout)).toBeLessThanOrEqual(paper === 'A3' ? 1 : 2);
        else expect(layout.scale).toBe(1);
      }
    }
  });

  test('lange Quellenangaben und Titel bleiben im Streifen, der Plan auf einem A3-Blatt', () => {
    const busy: Plan = {
      ...plan,
      title: 'Ein außerordentlich langer Titel für einen Spielplan an der Nordsee',
      sources: [
        '© OpenStreetMap-Mitwirkende (ODbL)',
        'OpenFreeMap, OpenMapTiles',
        'Höhen: Terrain Tiles auf AWS (Mapzen, USGS, NASA, EU-DEM Copernicus)',
        'Ländergrenzen: Natural Earth',
      ],
    };
    expect(pageCount(layoutPages(busy, { paper: 'A3', fit: false }))).toBe(1);
    const lines = wrap('eins zwei drei', textWidth('eins zwei', 3, 'medium') + 0.1, 3, 'medium');
    expect(lines).toEqual(['eins zwei', 'drei']);
    expect(JSON.stringify(buildCanvas(busy).shapes)).toContain('Natural Earth');
  });
});

describe('PDF nachgemessen', () => {
  let a3: string;
  let a4: string;
  beforeAll(async () => {
    [a3, a4] = await Promise.all([
      pdf('a3', plan, { paper: 'A3', fit: false }),
      pdf('a4', plan, { paper: 'A4', fit: false }),
    ]);
  });

  test('Seitenformat exakt A3 und A4, Schriften eingebettet, Text lesbar', () => {
    const sizes = (file: string) =>
      [...tool('pdfinfo', '-l', '99', file).matchAll(/size:\s+([\d.]+) x ([\d.]+)/g)].map((m) =>
        [m[1], m[2]].map((points) => (Number(points) / 72) * 25.4),
      );
    expect(sizes(a3)).toEqual([[expect.closeTo(420, 2), expect.closeTo(297, 2)]]);
    expect(sizes(a4)).toEqual(Array(3).fill([expect.closeTo(210, 2), expect.closeTo(297, 2)]));
    const list = tool('pdffonts', a3).trim().split('\n').slice(2);
    expect(list.length).toBeGreaterThan(0);
    for (const entry of list) expect(entry).toMatch(/Identity-H\s+yes/);
    const text = tool('pdftotext', a3, '-');
    for (const word of ['BRÜNSBEK', 'GROẞENHUDE', 'ØSTERBY', 'Hügel', 'Fähre']) {
      expect(text).toContain(word);
    }
  });

  test('Kontrollstrecke misst 100 mm, auch auf verkleinerten Seiten', async () => {
    const small = await pdf('a4klein', plan, { paper: 'A4', fit: true });
    for (const [file, page] of [[a3, 1], [a4, 3], [small, 2]] as const) {
      const image = raster(file, page, 10);
      // Durchgehend dunkle Strecken im unteren Teil; der Kartenrahmen ist deutlich länger.
      const runs = new Set<number>();
      for (let y = Math.round(image.height * 0.85); y < image.height; y++) {
        let run = 0;
        for (let x = 0; x < image.width; x++) {
          if (image.data[y * image.width + x]! < 200) run++;
          else {
            if (run > 900 && run < 1100) runs.add(run);
            run = 0;
          }
        }
      }
      const longest = Math.max(...runs);
      // Eine Linienbreite (0,15 mm) gehört dazu.
      expect(Math.abs(longest / 10 - 100)).toBeLessThanOrEqual(0.3);
    }
  });

  test('Felder messen 12,0 mm von Kante zu Kante', async () => {
    const image = raster(await pdf('raster', createPlan(8, 8), { paper: 'A4', fit: false }), 1, 20);
    // Zeile knapp über den Koordinaten im ersten Feld: dort stehen nur senkrechte Kanten.
    const { height } = buildCanvas(createPlan(8, 8));
    const y = Math.round(((297 - height) / 2 + 0.8 + 6.93 - 2) * 20);
    const lines: number[] = [];
    for (let x = 1; x < image.width; x++) {
      const dark = (at: number) => image.data[y * image.width + at]! < 225;
      if (dark(x) && !dark(x - 1)) lines.push(x / 20);
    }
    // Rahmen und erste Kante fallen zusammen, dahinter folgen die übrigen Kanten.
    const steps = lines.slice(2, 8).map((x, i) => x - lines[i + 1]!);
    expect(steps).toHaveLength(6);
    for (const step of steps) expect(Math.abs(step - 12)).toBeLessThanOrEqual(0.06);
  });

  test('die A4-Teile ergeben zusammen den A3-Plan', () => {
    const density = 5;
    const whole = raster(a3, 1, density);
    const layout = layoutPages(plan, { paper: 'A4', fit: false });
    const left = (420 - layout.width) / 2;
    const top = (297 - layout.height) / 2;
    tiles(layout).forEach((tile, i) => {
      const part = raster(a4, i + 1, density);
      const difference = (shift: number): number => {
        const from = [(210 - tile.width) / 2, (297 - tile.height) / 2] as const;
        let [sum, count] = [0, 0];
        for (let y = 1; y < tile.height - 1; y += 1 / density) {
          for (let x = 1; x < tile.width - 2; x += 1 / density) {
            const at = (image: Raster, px: number, py: number) =>
              image.data[Math.floor(py * density) * image.width + Math.floor(px * density)]!;
            const a = at(whole, left + tile.x + x + shift, top + tile.y + y);
            sum += Math.abs(a - at(part, from[0] + x, from[1] + y));
            count++;
          }
        }
        return sum / count;
      };
      const exact = Math.min(...[-0.2, -0.1, 0, 0.1, 0.2].map(difference));
      expect(exact).toBeLessThan(5);
      expect(difference(1)).toBeGreaterThan(3 * exact);
    });
  });
});
