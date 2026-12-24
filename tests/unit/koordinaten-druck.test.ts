/** Field coordinates grow to 6 pt for a print shop and still stay clear of everything else. */
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { parsePlan } from '../../src/core/file.ts';
import { HEX_MM } from '../../src/core/hex.ts';
import { createPlan, fieldName, type Plan } from '../../src/core/plan.ts';
import { borderPen, buildScene, COORDINATE_MM, RIVER_WIDTH, SHOP_COORDINATE_MM } from '../../src/render/scene.ts';
import { textWidth, type Shape, type TextShape } from '../../src/render/shapes.ts';
import { COLOR_STYLE } from '../../src/render/style.ts';
import { buildShopSheet } from '../../src/render/tiling.ts';

const texts = (shapes: readonly Shape[]): TextShape[] =>
  shapes.flatMap((s) => (s.type === 'text' ? [s] : s.type === 'group' ? texts(s.children) : []));
const coordinates = (shapes: readonly Shape[]) =>
  texts(shapes).filter((t) => t.fill === COLOR_STYLE.coordinates);
const example = (name: string): Plan =>
  parsePlan(readFileSync(new URL(`../../beispiele/${name}.dampfross.json`, import.meta.url), 'utf8'));

test('6 pt is 2.12 mm', () => {
  expect((SHOP_COORDINATE_MM / 25.4) * 72).toBeCloseTo(6, 1);
});

test.each(['AA46', 'BW46'])('%s fits a field beside a river and a border on either side', (name) => {
  // A river on an edge reaches this far into a field, with a border beside it.
  const reach = RIVER_WIDTH / 2 + borderPen(createPlan(8, 8), COLOR_STYLE).width;
  const half = textWidth(name, SHOP_COORDINATE_MM, 'medium') / 2;
  expect(half).toBeLessThan(HEX_MM / 2 - reach - 1);
});

test('the fields meant above exist on an A1 plan in portrait', () => {
  expect([fieldName('45,26'), fieldName('45,74')]).toEqual(['AA46', 'BW46']);
});

test('the print shop sheet writes them at 2.12 mm, the screen and home print at 1.7 mm', () => {
  const plan = createPlan(46, 75);
  const sizes = (shapes: readonly Shape[]) => [...new Set(coordinates(shapes).map((t) => t.size))];
  expect(sizes(buildShopSheet(plan, { bleed: 3 }).shapes)).toEqual([SHOP_COORDINATE_MM]);
  expect(sizes(buildScene(plan))).toEqual([COORDINATE_MM]);
  expect(coordinates(buildScene(plan)).map((t) => t.text)).toEqual(expect.arrayContaining(['AA46', 'BW46']));
});

test.each(['deutschland', 'nordseekueste', 'schweiz'])('%s: no coordinate meets a name or number', (name) => {
  const scene = buildScene(example(name), { coordinateSize: SHOP_COORDINATE_MM });
  const box = (t: TextShape) => {
    const width = textWidth(t.text, t.size, t.font);
    // Capitals and digits stand on the baseline and are about 0.7 of the size high.
    return { x1: t.x - width / 2, x2: t.x + width / 2, y1: t.y - 0.7 * t.size, y2: t.y };
  };
  const small = coordinates(scene).map(box);
  const others = texts(scene).filter((t) => t.fill !== COLOR_STYLE.coordinates).map(box);
  expect(small.length).toBeGreaterThan(100);
  const touching = small.filter((a) =>
    others.some((b) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2),
  );
  expect(touching).toEqual([]);
});
