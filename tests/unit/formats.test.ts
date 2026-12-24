import { expect, test } from 'vitest';
import { FORMATS, formatFor, formatName, formatOf } from '../../src/core/formats.ts';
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
