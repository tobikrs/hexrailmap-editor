/** The print shop PDF holds CMYK only, embedded fonts and text in pure black or white. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodePDFRawStream, PDFArray, PDFDocument, PDFRawStream, PDFRef } from 'pdf-lib';
import { describe, expect, test } from 'vitest';
import { parsePlan } from '../../src/core/file.ts';
import type { Plan } from '../../src/core/plan.ts';
import { cmykColors } from '../../src/render/cmyk.ts';
import { renderPdf } from '../../src/render/pdf.ts';
import { borderPen } from '../../src/render/scene.ts';
import type { Sheet } from '../../src/render/shapes.ts';
import { COLOR_STYLE, INK_SAVING_STYLE } from '../../src/render/style.ts';
import { buildShopSheet, buildShopSupplements } from '../../src/render/tiling.ts';
import { busy, fonts } from './druck-helfer.ts';

const folder = mkdtempSync(join(tmpdir(), 'dampfross-cmyk-'));
const example = (name: string): Plan =>
  parsePlan(readFileSync(new URL(`../../beispiele/${name}.dampfross.json`, import.meta.url), 'utf8'));

/** Every decompressed content stream of the pages, split into words. */
async function contents(bytes: Uint8Array): Promise<string[][]> {
  const document = await PDFDocument.load(bytes);
  return document.getPages().map((page) => {
    const entry = page.node.Contents()!;
    const streams = entry instanceof PDFArray ? entry.asArray() : [entry];
    return streams.flatMap((item) => {
      const stream = item instanceof PDFRef ? document.context.lookup(item) : item;
      const data = decodePDFRawStream(stream as PDFRawStream).decode();
      return Buffer.from(data).toString('latin1').split(/\s+/).filter(Boolean);
    });
  });
}

/** All dictionaries of the file as text, to find colour spaces outside the content streams. */
async function objects(bytes: Uint8Array): Promise<string> {
  const document = await PDFDocument.load(bytes);
  return document.context
    .enumerateIndirectObjects()
    .map(([, object]) => (object instanceof PDFRawStream ? object.dict.toString() : object.toString()))
    .join('\n');
}

const RGB_OR_OTHER = ['rg', 'RG', 'g', 'G', 'cs', 'CS', 'sc', 'SC', 'scn', 'SCN', 'sh'];

/** The CMYK colour of every text that is drawn, filled or (for the halo) stroked. */
function textColors(words: readonly string[]): { mode: string; color: string }[] {
  let state = { fill: '', stroke: '', mode: '0' };
  const stack: (typeof state)[] = [];
  const found: { mode: string; color: string }[] = [];
  words.forEach((word, i) => {
    const four = () => words.slice(i - 4, i).join(' ');
    if (word === 'q') stack.push({ ...state });
    else if (word === 'Q') state = stack.pop()!;
    else if (word === 'k') state.fill = four();
    else if (word === 'K') state.stroke = four();
    else if (word === 'Tr') state.mode = words[i - 1]!;
    else if (word === 'Tj') found.push({ mode: state.mode, color: state.mode === '1' ? state.stroke : state.fill });
  });
  return found;
}

async function shop(plan: Plan, inkSaving: boolean, sheets?: Sheet[]): Promise<Uint8Array> {
  const pages = sheets ?? [
    buildShopSheet(plan, { bleed: 3, inkSaving }),
    buildShopSupplements(plan, { bleed: 3, inkSaving })[0]!,
  ];
  return renderPdf(pages, fonts, plan.title, { cmyk: cmykColors(plan, { inkSaving }) });
}

test('every colour of both styles has an entry', () => {
  for (const [style, inkSaving] of [[COLOR_STYLE, false], [INK_SAVING_STYLE, true]] as const) {
    const color = cmykColors({}, { inkSaving });
    const all = Object.values(style).flatMap((value) => (typeof value === 'object' ? Object.values(value) : value));
    for (const hex of all.filter((value): value is string => typeof value === 'string')) {
      expect(() => color(hex), hex).not.toThrow();
    }
  }
});

test('a colour without an entry is an error', async () => {
  expect(() => cmykColors({})('#123456')).toThrow('#123456');
  const sheet: Sheet = { width: 10, height: 10, shapes: [{ type: 'path', path: [['M', 0, 0]], fill: '#123456' }] };
  await expect(renderPdf([sheet], fonts, '', { cmyk: cmykColors({}) })).rejects.toThrow('#123456');
});

test('the border colour is mixed in CMYK like on screen', () => {
  const plan = example('deutschland');
  const pen = borderPen(plan, COLOR_STYLE);
  const color = cmykColors(plan);
  expect(pen.color).not.toBe(COLOR_STYLE.border);
  // Same share of red as in the screen colour: read it from the green channel.
  const green = (hex: string) => parseInt(hex.slice(3, 5), 16);
  const share = (255 - green(pen.color)) / (255 - green(COLOR_STYLE.border));
  expect(color(pen.color)[1] / 100).toBeCloseTo(share, 1);
  expect(color(pen.color)[2] / 90).toBeCloseTo(share, 1);
  expect(color(pen.rim)[3]).toBeGreaterThan(4);
  expect(color(pen.rim)[3]).toBeLessThan(9);
});

const PLANS: [string, () => Plan][] = [
  ['Deutschland', () => example('deutschland')],
  ['Nordseeküste', () => example('nordseekueste')],
  ['all legend entries on A2', () => busy(46, 34)],
];

describe.each(PLANS)('%s', (_name, load) => {
  test.each([false, true])('no RGB, ink saving %s', async (inkSaving) => {
    const bytes = await shop(load(), inkSaving);
    const pages = await contents(bytes);
    expect(pages).toHaveLength(2);
    for (const words of pages) {
      const used = new Set(words);
      expect(RGB_OR_OTHER.filter((operator) => used.has(operator))).toEqual([]);
      expect(used.has('k') && used.has('K')).toBe(true);
      // Text is black without any coloured ink, or white.
      const colors = textColors(words);
      expect(colors.length).toBeGreaterThan(10);
      for (const { color } of colors) expect(color).toMatch(/^0 0 0 [\d.]+$/);
    }
    expect(await objects(bytes)).not.toMatch(/DeviceRGB|CalRGB|ICCBased|DeviceN|Separation|\/Image/);
    const file = join(folder, 'fonts.pdf');
    writeFileSync(file, bytes);
    const list = execFileSync('pdffonts', [file], { encoding: 'utf8' }).trim().split('\n').slice(2);
    expect(list.length).toBeGreaterThan(0);
    for (const line of list) expect(line).toMatch(/Identity-H\s+yes/);
  });
});

test('without the CMYK option the colours stay RGB', async () => {
  const plan = example('nordseekueste');
  const [words] = await contents(await renderPdf([buildShopSheet(plan, { bleed: 0 })], fonts, ''));
  expect(words).toContain('rg');
  expect(words).not.toContain('k');
});
