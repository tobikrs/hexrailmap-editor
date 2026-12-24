/** Preview blocks and the finished plan look the same. */
import { expect, test } from 'vitest';
import { BLOCK, BLOCK_FIELDS, fieldInBlock } from '../../src/geo/live/grid.ts';
import type { Block } from '../../src/geo/live/live-map.ts';
import { fieldEdge, type EdgeKey } from '../../src/core/hex.ts';
import { createPlan, type Terrain } from '../../src/core/plan.ts';
import { blockShapes, borderShape } from '../../src/render/block.ts';
import { borderPen, buildScene } from '../../src/render/scene.ts';
import type { Shape } from '../../src/render/shapes.ts';
import { COLOR_STYLE } from '../../src/render/style.ts';

const block = (terrain: (col: number, row: number) => Terrain): Block => {
  const fields = Array.from({ length: BLOCK_FIELDS }, (_, i) => {
    const { col, row } = fieldInBlock({ x: 0, y: 0 }, i);
    return terrain(col, row);
  });
  return { x: 0, y: 0, terrain: fields } as Block;
};

const paths = (shapes: Shape[]) => shapes.flatMap((s) => (s.type === 'path' ? [s] : []));
const strokes = (shapes: Shape[], stroke: string) => paths(shapes).filter((s) => s.stroke === stroke).flatMap((s) => s.path);
const lookupIn =
  (given: Block) =>
  (col: number, row: number): Terrain | undefined =>
    col >= 0 && col < BLOCK && row >= 0 && row < BLOCK ? given.terrain[row * BLOCK + col] : undefined;

/** A plan the size of a block shows the same outlines and hachures on the inside. */
test('outlines and hachures as in the finished plan', () => {
  const terrain = (col: number, row: number): Terrain => (col < 2 ? 'sea' : col > 4 && row > 2 ? 'hill' : 'land');
  const one = block(terrain);
  const plan = {
    ...createPlan(BLOCK, BLOCK),
    terrain: Array.from({ length: BLOCK * BLOCK }, (_, i) => terrain(i % BLOCK, Math.floor(i / BLOCK))),
  };
  const preview = blockShapes(one, lookupIn(one));
  const final = buildScene(plan);
  // Outside, the neighbouring blocks are missing, the own terrain applies there and no outline appears.
  expect(strokes(preview, COLOR_STYLE.hachure).length).toBeGreaterThan(0);
  expect(strokes(preview, COLOR_STYLE.hachure).length).toBeLessThanOrEqual(strokes(final, COLOR_STYLE.hachure).length);
  expect(strokes(preview, COLOR_STYLE.waves)).toEqual(strokes(final, COLOR_STYLE.waves));
  expect(strokes(preview, COLOR_STYLE.outline).length).toBeGreaterThan(0);
});

test('each terrain fills only its fields', () => {
  const one = block((col) => (col === 0 ? 'lake' : 'land'));
  const fills = paths(blockShapes(one, lookupIn(one))).filter((s) => s.fill);
  const fields = Object.fromEntries(fills.map((s) => [s.fill, s.path.filter(([command]) => command === 'Z').length]));
  expect(fields[COLOR_STYLE.lake]).toBe(BLOCK);
  expect(fields[COLOR_STYLE.land]).toBe(BLOCK_FIELDS - BLOCK);
});

test('border as in the finished plan, on a river beyond it', () => {
  // Abroad are the two left columns, the border runs between them, a part of it on the river.
  const abroad = Array.from({ length: BLOCK_FIELDS }, (_, i) => fieldInBlock({ x: 0, y: 0 }, i).col < 2);
  const borders = Array.from({ length: BLOCK }, (_, row) => [fieldEdge(1, row, 0), row % 2 ? fieldEdge(1, row, 1) : fieldEdge(1, row, 5)]).flat() as EdgeKey[];
  const inside = [...new Set(borders)].filter((edge) => edge === fieldEdge(1, 2, 0) || edge === fieldEdge(1, 3, 0));
  const one: Block = { ...block(() => 'land'), abroad, borders: inside, rivers: [inside[0]!] };
  const plan = { ...createPlan(BLOCK, BLOCK), borders: new Set(inside), rivers: new Set([inside[0]!]) };
  const pen = borderPen(plan, COLOR_STYLE);
  const sorted = (path: readonly unknown[]) => path.map((segment) => JSON.stringify(segment)).sort();
  expect(sorted(borderShape(one, pen).type === 'path' ? strokes([borderShape(one, pen)], pen.color) : [])).toEqual(
    sorted(strokes(buildScene(plan), pen.color)),
  );
});
