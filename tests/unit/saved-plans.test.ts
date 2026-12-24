/**
 * Every plan file format that the app reads has a kept plan of that format, and all of them open. A new format
 * without a file of its own turns this red. The kept files are never regenerated.
 */
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { FILE_VERSION, OLDEST_VERSION, parsePlan } from '../../src/core/file.ts';

const formats = Array.from({ length: FILE_VERSION - OLDEST_VERSION + 1 }, (_, i) => OLDEST_VERSION + i);

test.each(formats)('the kept plan of format %i opens', (format) => {
  const text = readFileSync(new URL(`../fixtures/beispiel-format${format}.dampfross.json`, import.meta.url), 'utf8');
  expect((JSON.parse(text) as { version: number }).version).toBe(format);
  const plan = parsePlan(text);
  expect(plan.places.length).toBeGreaterThan(30);
  expect(plan.ferries.length).toBeGreaterThan(0);
  expect(plan.dice).toEqual(format < 5 ? undefined : [6, 8]);
});
