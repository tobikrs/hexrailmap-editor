import { expect, test } from 'vitest';
import { boardSize } from '../../src/core/hex.ts';
import { createBoard } from '../../src/geo/generate/board.ts';
import { chooseSpecials } from '../../src/geo/generate/places.ts';
import type { Settlement } from '../../src/geo/generate/types.ts';

const capital = (x: number, y: number): Settlement => ({
  name: 'Fernstadt',
  kind: 'city',
  rank: 1,
  detail: -3,
  capital: true,
  at: { x, y },
});

const found = (cols: number, rows: number, at: Settlement) =>
  chooseSpecials(createBoard(cols, rows), [at], () => true, 6).map((s) => s.name);

test('a portrait plan looks for special targets as far as its longer side', () => {
  const { width, height } = boardSize(22, 34);
  // Further below the plan than it is wide, but not as far as it is high.
  expect(found(22, 34, capital(width / 2, height + width * 1.05))).toEqual(['Fernstadt']);
  expect(found(22, 34, capital(width / 2, height * 2.05))).toEqual([]);
});

test('a landscape plan still looks one plan width far', () => {
  const { width, height } = boardSize(32, 24);
  expect(found(32, 24, capital(width / 2, height + width * 0.9))).toEqual(['Fernstadt']);
  expect(found(32, 24, capital(width / 2, height + width * 1.05))).toEqual([]);
});
