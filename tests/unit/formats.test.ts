import { expect, test } from 'vitest';
import { FORMATS, formatFor, formatName, formatOf, turnedFor } from '../../src/core/formats.ts';
import { DEFAULT_COLS, DEFAULT_ROWS } from '../../src/core/hex.ts';
import { MAX_COLS, MAX_ROWS } from '../../src/core/plan.ts';

test('lists the six formats with their field counts and margins', () => {
  expect(FORMATS.map((f) => [formatName(f), f.cols, f.rows, f.margin])).toEqual([
    ['A3 quer', 32, 24, 10],
    ['A3 hoch', 22, 34, 10],
    ['A2 quer', 46, 34, 15],
    ['A2 hoch', 31, 51, 15],
    ['A1 quer', 66, 51, 15],
    ['A1 hoch', 46, 75, 15],
  ]);
});

test('the first format is the default size and every format is a valid plan', () => {
  expect([FORMATS[0]!.cols, FORMATS[0]!.rows]).toEqual([DEFAULT_COLS, DEFAULT_ROWS]);
  for (const f of FORMATS) expect(f.cols <= MAX_COLS && f.rows <= MAX_ROWS).toBe(true);
});

test('maps columns and rows to a format, anything else is custom', () => {
  for (const f of FORMATS) expect(formatOf(f.cols, f.rows)).toBe(f);
  expect(formatOf(34, 22)).toBeNull();
  expect(formatOf(22, 33)).toBeNull();
  expect(formatFor('A2', true)).toMatchObject({ cols: 31, rows: 51 });
});

test('offers the turned format only for a clearly different area', () => {
  const tall = { width: 630, height: 870 };
  const wide = { width: 870, height: 630 };
  const square = { width: 800, height: 900 };
  expect(turnedFor(32, 24, tall)).toBe(formatFor('A3', true));
  expect(turnedFor(66, 51, tall)).toBe(formatFor('A1', true));
  expect(turnedFor(32, 24, wide)).toBeNull();
  expect(turnedFor(32, 24, square)).toBeNull();
  expect(turnedFor(31, 51, wide)).toBe(formatFor('A2', false));
  expect(turnedFor(31, 51, tall)).toBeNull();
  expect(turnedFor(20, 30, wide)).toBeNull();
});
