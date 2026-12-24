import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Topology } from 'topojson-specification';
import { expect, test } from 'vitest';
import { outlinePath, overviewOf, WORLD } from '../../src/geo/overview.ts';

const file = createRequire(import.meta.url).resolve('world-atlas/countries-110m.json');
const path = outlinePath(JSON.parse(readFileSync(file, 'utf8')) as Topology);
const points = [...path.matchAll(/([ML])(-?[\d.]+) (-?[\d.]+)/g)].map((m) => ({
  pen: m[1]!,
  x: Number(m[2]),
  y: Number(m[3]),
}));

test('outlines stay within the world and never streak across it', () => {
  expect(points.length).toBeGreaterThan(5_000);
  let longest = 0;
  points.forEach((p, i) => {
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.x).toBeLessThanOrEqual(WORLD);
    if (p.pen === 'L') longest = Math.max(longest, Math.hypot(p.x - points[i - 1]!.x, p.y - points[i - 1]!.y));
  });
  // Far below half the world, which a line jumping the date line would cross.
  expect(longest).toBeLessThan(WORLD / 10);
});

test('the date line itself is not drawn', () => {
  points.forEach((p, i) => {
    if (p.pen !== 'L') return;
    const edge = (x: number) => x < 2 || x > WORLD - 2;
    expect(edge(p.x) && edge(points[i - 1]!.x)).toBe(false);
  });
});

test('the window spans 2500 km, or three frames where that is more', () => {
  const size = { width: 190, height: 128 };
  const at = (metersPerField: number) => overviewOf({ lat: 0, lon: 0, metersPerField, cols: 32, rows: 24 }, size);
  const perUnit = 40_075_017 / WORLD;
  expect((at(1_000).view.width * perUnit) / 1000).toBeCloseTo(2500, -1);
  const far = at(60_000);
  expect(far.view.width / far.mark.width).toBeCloseTo(3, 5);
  // A tiny frame is still visible.
  const near = at(100);
  expect((near.mark.width / near.view.width) * size.width).toBeGreaterThanOrEqual(4);
});

test('the frame is centred in the window', () => {
  const { view, mark } = overviewOf({ lat: 53, lon: 8, metersPerField: 5_000, cols: 22, rows: 34 }, { width: 190, height: 128 });
  expect(mark.x + mark.width / 2).toBeCloseTo(view.x + view.width / 2, 3);
  expect(mark.y + mark.height / 2).toBeCloseTo(view.y + view.height / 2, 3);
});
