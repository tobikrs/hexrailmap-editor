import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { parsePlan } from '../../src/core/file.ts';
import { createPlan, type Plan } from '../../src/core/plan.ts';
import { BUILD_COSTS, FERRY_PURCHASE, FERRY_USE } from '../../src/core/rules.ts';
import { renderPdf, type FontFiles } from '../../src/render/pdf.ts';
import { buildSupplements } from '../../src/render/sheet.ts';
import { textWidth, type Shape, type TextShape } from '../../src/render/shapes.ts';
import { buildPages } from '../../src/render/tiling.ts';
import { tempFolder } from './temp-folder.ts';

const folder = tempFolder();
const plan = parsePlan(
  readFileSync(new URL('../fixtures/beispiel.dampfross.json', import.meta.url), 'utf8'),
);
const font = (path: string) =>
  readFileSync(new URL(`../../node_modules/@expo-google-fonts/fira-sans/${path}.ttf`, import.meta.url));
const fonts: FontFiles = {
  medium: font('500Medium/FiraSans_500Medium'),
  bold: font('700Bold/FiraSans_700Bold'),
  italic: font('400Regular_Italic/FiraSans_400Regular_Italic'),
};

/** The texts of the page itself, without the symbols of the legend and the sources in groups. */
const texts = (shapes: readonly Shape[]): TextShape[] =>
  shapes.filter((s): s is TextShape => s.type === 'text');

const LONG = 'Sankt Peter-Ording an der äußersten Straße';
const busy: Plan = {
  ...plan,
  places: plan.places.map((p, i) => (i < 3 ? { ...p, name: LONG } : p)),
  sources: ['© OpenStreetMap-Mitwirkende (ODbL)', 'Ländergrenzen: Natural Earth'],
};

describe('supplement sheet', () => {
  test('A4 portrait with all numbers, special destinations and costs from rules.ts', () => {
    const sheet = buildSupplements(plan)[0]!;
    expect([sheet.width, sheet.height]).toEqual([210, 297]);
    const all = texts(sheet.shapes).map((t) => t.text);
    for (let tens = 1; tens <= 6; tens++) {
      for (let ones = 1; ones <= 6; ones++) expect(all).toContain(`${tens}${ones}`);
    }
    for (let n = 1; n <= 6; n++) expect(all).toContain(`S${n}`);
    // A town with three numbers stands at each of them.
    expect(all.filter((t) => t === 'Magdheim')).toHaveLength(3);
    for (const cost of [...Object.values(BUILD_COSTS), FERRY_PURCHASE, FERRY_USE]) {
      expect(all).toContain(`${cost}`);
    }
  });

  test('missing numbers are marked as not assigned', () => {
    const all = texts(buildSupplements(createPlan(8, 8))[0]!.shapes).map((t) => t.text);
    expect(all.filter((t) => t === 'nicht vergeben')).toHaveLength(42);
  });

  test('long names stay in their column, everything on the page', () => {
    const sheet = buildSupplements(busy)[0]!;
    const long = texts(sheet.shapes).filter((t) => t.text === LONG);
    expect(long.length).toBeGreaterThanOrEqual(3);
    for (const t of long) {
      expect(t.size).toBeGreaterThan(2.4);
      expect(textWidth(t.text, t.size, t.font)).toBeLessThanOrEqual(65.01);
    }
    const lowest = sheet.shapes.map((s) =>
      s.type === 'text' ? s.y : s.type === 'group' ? (s.y ?? 0) + 8 : 0,
    );
    expect(Math.max(...lowest)).toBeLessThan(287);
  });

  test('goes into the PDF as the last page, umlauts and ß readable', async () => {
    const pages = buildPages(busy, { paper: 'A3', fit: false, supplement: true });
    expect(pages).toHaveLength(2);
    const file = join(folder, 'beiblatt.pdf');
    writeFileSync(file, await renderPdf(pages, fonts, busy.title));
    const text = execFileSync('pdftotext', ['-f', '2', '-layout', file, '-'], { encoding: 'utf8' });
    for (const word of [LONG, 'Würfelnummern', 'Von Hügel zu Hügel', 'Fähre kaufen', 'Natural Earth']) {
      expect(text).toContain(word);
    }
    const list = execFileSync('pdffonts', [file], { encoding: 'utf8' }).trim().split('\n').slice(2);
    for (const entry of list) expect(entry).toMatch(/Identity-H\s+yes/);
  });
});
