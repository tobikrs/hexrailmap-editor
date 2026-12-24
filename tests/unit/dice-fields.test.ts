import { describe, expect, test } from 'vitest';
import { diceFromSides, type Dice } from '../../src/core/dice.ts';
import { RING } from '../../src/render/labels.ts';
import { placeSymbol } from '../../src/render/scene.ts';
import { textWidth, type TextShape } from '../../src/render/shapes.ts';
import { COLOR_STYLE } from '../../src/render/style.ts';

const texts = (dice: Dice, numbers: number[], kind: 'town' | 'special' = 'town') =>
  placeSymbol({ kind, numbers }, { x: 0, y: 0 }, COLOR_STYLE, dice).filter((s): s is TextShape => s.type === 'text');

const three = diceFromSides([6, 6, 6])!;
const tens = diceFromSides([10, 10])!;

describe('Numbers in the fields', () => {
  test.each([
    [[222], ['222']],
    [[222, 224], ['222', '224']],
    [[222, 223], ['222', '223']],
    [[222, 223, 224], ['222–', '224']],
    [[222, 224, 225], ['222', '224', '225']],
  ])('three digit numbers %j are written as %j', (numbers, lines) => {
    const shapes = texts(three, numbers);
    expect(shapes.map((t) => t.text)).toEqual(lines);
    // One above the other, readable in print and inside the ring.
    const inner = RING.outer - RING.width;
    for (const [i, { y, size, text, x }] of shapes.entries()) {
      expect(x).toBe(0);
      if (i > 0) expect(y - shapes[i - 1]!.y).toBeGreaterThan(size * 0.7);
      expect(size).toBeGreaterThanOrEqual(2.5);
      // Only the digits reach up into the narrowing part, a trailing dash sits at mid height.
      const half = textWidth(text.replace('–', ''), size, 'bold') / 2;
      // Half height of a hexagon with the point up, at the outer edge of the text.
      const room = (2 * inner - half) / Math.sqrt(3);
      expect(half).toBeLessThan(inner);
      expect(Math.max(-(y - size * 0.69), y)).toBeLessThanOrEqual(room);
    }
  });

  test('two digit numbers stay side by side, with their leading zero', () => {
    expect(texts(tens, [0]).map((t) => t.text)).toEqual(['00']);
    expect(texts(tens, [5, 6]).map((t) => t.text)).toEqual(['05/06']);
    expect(texts(tens, [5, 6, 7]).map((t) => t.text)).toEqual(['05/', '06/07']);
  });

  test('special goals do not change with the dice', () => {
    expect(texts(three, [3], 'special')).toEqual(texts(tens, [3], 'special'));
    expect(texts(three, [3], 'special')[0]!.text).toBe('S3');
  });
});
