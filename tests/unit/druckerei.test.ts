/** The PDF for a print shop: bleed, page boxes, safety distance. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { FORMATS, formatName } from '../../src/core/formats.ts';
import { createPlan } from '../../src/core/plan.ts';
import { renderPdf } from '../../src/render/pdf.ts';
import { buildCanvas } from '../../src/render/sheet.ts';
import type { Sheet } from '../../src/render/shapes.ts';
import {
  buildShopSheet,
  buildShopSupplements,
  PAPER_SIZES,
  shopPaper,
} from '../../src/render/tiling.ts';
import { busy, fonts, raster } from './druck-helfer.ts';

const folder = mkdtempSync(join(tmpdir(), 'dampfross-shop-'));

async function pdf(name: string, sheet: Sheet): Promise<string> {
  const file = join(folder, `${name}.pdf`);
  writeFileSync(file, await renderPdf([sheet], fonts, name));
  return file;
}

/** `pdfinfo -box` in millimetres: left, bottom, right, top. */
function boxes(file: string): Record<'Media' | 'Bleed' | 'Trim', number[]> {
  const info = execFileSync('pdfinfo', ['-box', file], { encoding: 'utf8' });
  const box = (name: string) =>
    new RegExp(`${name}Box:\\s+([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)`)
      .exec(info)!
      .slice(1)
      .map((points) => (Number(points) / 72) * 25.4);
  return { Media: box('Media'), Bleed: box('Bleed'), Trim: box('Trim') };
}

const near = (values: number[]) => values.map((value) => expect.closeTo(value, 1));

describe.each(FORMATS)('$paper, portrait $portrait', (format) => {
  const { paper, portrait, cols, rows, margin } = format;
  const name = formatName(format).replace(' ', '-');
  const [short, long] = PAPER_SIZES[paper];
  const [width, height] = portrait ? [short, long] : [long, short];

  test.each([0, 3, 10])('boxes with %i mm bleed', async (bleed) => {
    const plan = createPlan(cols, rows);
    expect(shopPaper(plan)).toBe(paper);
    const file = await pdf(`${name}-${bleed}`, buildShopSheet(plan, { bleed }));
    const page = [0, 0, width! + 2 * bleed, height! + 2 * bleed];
    expect(boxes(file)).toEqual({
      Media: near(page),
      Bleed: near(page),
      Trim: near([bleed, bleed, width! + bleed, height! + bleed]),
    });
  });

  test('fields measure 12.0 mm in the file for the print shop', async () => {
    const plan = createPlan(cols, rows);
    const image = raster(await pdf(`${name}-blank`, buildShopSheet(plan, { bleed: 3 })), 1, 10);
    // Just above the coordinates of the first field, where only upright edges cross.
    const y = Math.round((3 + (height! - buildCanvas(plan).height) / 2 + 0.8 + 6.93 - 2) * 10);
    const lines: number[] = [];
    for (let x = 1; x < image.width; x++) {
      const dark = (at: number) => image.data[y * image.width + at]! < 225;
      if (dark(x) && !dark(x - 1)) lines.push(x / 10);
    }
    // Frame and first edge coincide; after them every line is one field further.
    const inner = lines.slice(1, cols);
    expect(inner).toHaveLength(cols - 1);
    expect((inner.at(-1)! - inner[0]!) / (inner.length - 1)).toBeCloseTo(12, 1);
  });

  test('keeps the safety distance to the cut and has nothing outside of it', async () => {
    const bleed = 3;
    const image = raster(await pdf(`${name}-full`, buildShopSheet(busy(cols, rows), { bleed })), 1, 2);
    let [left, top, right, bottom] = [image.width, image.height, 0, 0];
    for (let y = 0; y < image.height; y++) {
      for (let x = 0; x < image.width; x++) {
        if (image.data[y * image.width + x]! >= 250) continue;
        [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
      }
    }
    for (const gap of [left, top, image.width - 1 - right, image.height - 1 - bottom]) {
      expect(gap / 2 - bleed).toBeGreaterThanOrEqual(margin - 0.6);
    }
  });
});

test('no sheet for a plan bigger than A1', () => {
  expect(shopPaper(createPlan(120, 80))).toBeNull();
  expect(() => buildShopSheet(createPlan(120, 80), { bleed: 3 })).toThrow();
});

test('the supplement gets the same bleed on A4', async () => {
  const file = await pdf('supplement', buildShopSupplements(createPlan(32, 24), { bleed: 3 })[0]!);
  expect(boxes(file).Trim).toEqual(near([3, 3, 213, 300]));
});
