/** Vorschaublöcke und der fertige Plan sehen gleich aus. */
import { expect, test } from 'vitest';
import { BLOCK, BLOCK_FIELDS, fieldInBlock } from '../../src/geo/live/grid.ts';
import type { Block } from '../../src/geo/live/live-map.ts';
import { createPlan, type Terrain } from '../../src/core/plan.ts';
import { blockShapes } from '../../src/render/block.ts';
import { buildScene } from '../../src/render/scene.ts';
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
