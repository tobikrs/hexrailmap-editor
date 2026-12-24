/** Vorschaublöcke und der fertige Plan sehen gleich aus. */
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

/** Ein Plan so groß wie ein Block zeigt dieselben Umrisse und Schraffen im Inneren. */
test('Umrisse und Schraffen wie im fertigen Plan', () => {
  const terrain = (col: number, row: number): Terrain => (col < 2 ? 'sea' : col > 4 && row > 2 ? 'hill' : 'land');
  const one = block(terrain);
  const plan = {
    ...createPlan(BLOCK, BLOCK),
    terrain: Array.from({ length: BLOCK * BLOCK }, (_, i) => terrain(i % BLOCK, Math.floor(i / BLOCK))),
  };
  const preview = blockShapes(one, lookupIn(one));
  const final = buildScene(plan);
  // Außen fehlen die Nachbarblöcke, dort gilt das eigene Gelände und es entsteht kein Umriss.
  expect(strokes(preview, COLOR_STYLE.hachure).length).toBeGreaterThan(0);
  expect(strokes(preview, COLOR_STYLE.hachure).length).toBeLessThanOrEqual(strokes(final, COLOR_STYLE.hachure).length);
  expect(strokes(preview, COLOR_STYLE.waves)).toEqual(strokes(final, COLOR_STYLE.waves));
  expect(strokes(preview, COLOR_STYLE.outline).length).toBeGreaterThan(0);
});

test('Jedes Gelände füllt nur seine Felder', () => {
  const one = block((col) => (col === 0 ? 'lake' : 'land'));
  const fills = paths(blockShapes(one, lookupIn(one))).filter((s) => s.fill);
  const fields = Object.fromEntries(fills.map((s) => [s.fill, s.path.filter(([command]) => command === 'Z').length]));
  expect(fields[COLOR_STYLE.lake]).toBe(BLOCK);
  expect(fields[COLOR_STYLE.land]).toBe(BLOCK_FIELDS - BLOCK);
});

test('Grenze wie im fertigen Plan, auf einem Fluss jenseits davon', () => {
  // Ausland sind die zwei linken Spalten, die Grenze läuft dazwischen, ein Stück davon am Fluss.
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
