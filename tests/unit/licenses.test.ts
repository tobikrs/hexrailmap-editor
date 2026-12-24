/** What the build ships must come with its license text. Builds the app once, with source maps to check against. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, expect, test } from 'vitest';
import { collectLicenses, LICENSE_FILE, licenseText, type PackageLicense } from '../../scripts/licenses.ts';
import { tempFolder } from './temp-folder.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const out = tempFolder();
let list: PackageLicense[];

beforeAll(() => {
  execFileSync(
    process.execPath,
    [join(root, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', out, '--emptyOutDir', '--sourcemap'],
    { cwd: root, env: { ...process.env, NODE_ENV: 'production' }, stdio: 'pipe' },
  );
  list = JSON.parse(readFileSync(join(out, LICENSE_FILE), 'utf8')) as PackageLicense[];
}, 120_000);

const names = () => list.map((entry) => entry.name);

test('every shipped package has its text', () => {
  expect(list.filter((entry) => entry.text.length < 100 || !entry.license).map((entry) => entry.name)).toEqual([]);
});

test('every package in the source maps of the build is listed', () => {
  const maps = (readdirSync(out, { recursive: true }) as string[]).filter((path) => path.endsWith('.map'));
  expect(maps.length).toBeGreaterThan(3);
  const mapped = maps.flatMap((path) => {
    const { sources } = JSON.parse(readFileSync(join(out, path), 'utf8')) as { sources: string[] };
    return sources.flatMap((source) => [...source.matchAll(/node_modules\/((?:@[^/]+\/)?[^/]+)/g)].map((m) => m[1]!));
  });
  expect([...new Set(mapped)].filter((name) => !names().includes(name))).toEqual([]);
});

test('files that are shipped as they are and code inside other packages count, too', () => {
  expect(names()).toEqual(
    expect.arrayContaining([
      // Fonts and atlas are assets, the worker of MapLibre is copied, earcut and tinyqueue lie inside MapLibre.
      '@expo-google-fonts/fira-sans',
      '@fontsource-variable/fraunces',
      '@fontsource-variable/geist',
      'world-atlas',
      'maplibre-gl',
      'earcut',
      'tinyqueue',
      'svelte',
      'pdf-lib',
      'restructure (in @pdf-lib/fontkit)',
    ]),
  );
  expect(list[0]!.name).toBe('HexRailMap Editor');
  expect(list[0]!.text).toContain('GNU AFFERO GENERAL PUBLIC LICENSE');
});

test('a package without a license file has no text unless one is stored for it', () => {
  const folder = join(out, 'node_modules/ohne-lizenz');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'package.json'), '{"name":"ohne-lizenz","version":"1.0.0","license":"MIT"}');
  expect(licenseText(folder, 'ohne-lizenz', join(root, 'licenses'))).toBe('');
  expect(collectLicenses([folder]).find((entry) => entry.name === 'ohne-lizenz')!.text).toBe('');
});
