import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { downMessage, ELEVATION_DOWN, ELEVATION_URL, MAP_DOWN, REPOSITORY_URL, TILEJSON_URL } from '../../src/geo/services.ts';

const SOURCE = new URL('../../src', import.meta.url).pathname;

test('only one file names the addresses of foreign hosts', () => {
  const elsewhere = (readdirSync(SOURCE, { recursive: true }) as string[])
    .filter((path) => /\.(ts|svelte|css)$/.test(path) && path !== join('geo', 'services.ts'))
    .flatMap((path) =>
      readFileSync(join(SOURCE, path), 'utf8')
        .split('\n')
        // Comments may cite; the namespaces of SVG are no addresses.
        .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line) && /https?:\/\/(?!www\.w3\.org)/.test(line))
        .map((line) => `${path}: ${line.trim()}`),
    );
  expect(elsewhere).toEqual([]);
});

test('the repository is named in that file only', () => {
  const naming = (readdirSync(SOURCE, { recursive: true }) as string[])
    .filter((path) => /\.(ts|svelte|css|html)$/.test(path))
    .filter((path) => readFileSync(join(SOURCE, path), 'utf8').includes(new URL(REPOSITORY_URL).pathname));
  expect(naming).toEqual([join('geo', 'services.ts')]);
});

test('a failed request names its service', () => {
  expect(downMessage(TILEJSON_URL)).toBe(MAP_DOWN);
  expect(downMessage(ELEVATION_URL.replace('{z}', '1'))).toBe(ELEVATION_DOWN);
});
