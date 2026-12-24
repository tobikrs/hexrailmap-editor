/** App, `package.json` and build name the same version, and the links lead to exactly that state. */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import config from '../../vite.config.ts';
import { buildConstants, commitOf } from '../../scripts/version.ts';
import { REPOSITORY_URL } from '../../src/geo/services.ts';
import { VERSION, versionInfo } from '../../src/ui/version.ts';
import { tempFolder } from './temp-folder.ts';

const ROOT = new URL('../..', import.meta.url).pathname;
const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string };

test('the build takes the version from package.json', () => {
  expect(config.define).toEqual(buildConstants());
  expect(__APP_VERSION__).toBe(version);
  expect(versionInfo(__APP_VERSION__, '', true).label).toBe(`Version ${version}`);
});

test('by default the app is a development state and links to its commit', () => {
  const head = execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  // A downloaded archive has no commit, see below; here there is a checkout.
  expect(__APP_COMMIT__).toBe(head);
  expect(VERSION).toEqual({
    label: 'Entwicklungsstand',
    id: `development ${head.slice(0, 7)}`,
    source: `${REPOSITORY_URL}/tree/${head}`,
    changes: null,
  });
});

test('a release names its number and links to its tag', () => {
  expect(versionInfo('1.0.0', 'abc', true)).toEqual({
    label: 'Version 1.0.0',
    id: '1.0.0',
    source: `${REPOSITORY_URL}/tree/v1.0.0`,
    changes: `${REPOSITORY_URL}/releases/tag/v1.0.0`,
  });
});

test('without Git the build still works, as a development state without commit', () => {
  const folder = tempFolder();
  writeFileSync(join(folder, 'package.json'), '{ "version": "1.2.3" }');
  expect(buildConstants(folder)).toEqual({ __APP_VERSION__: '"1.2.3"', __APP_COMMIT__: '""' });
  expect(versionInfo('1.2.3', '', false)).toMatchObject({ label: 'Entwicklungsstand', source: REPOSITORY_URL });
});

test('an archive inside another repository does not take over its commit', () => {
  const outer = tempFolder();
  const inner = join(outer, 'unpacked');
  mkdirSync(inner);
  cpSync(join(ROOT, 'package.json'), join(inner, 'package.json'));
  const git = (...args: string[]) => execFileSync('git', ['-C', outer, ...args], { stdio: 'ignore' });
  git('init');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '--allow-empty', '-m', 'outer');
  expect(commitOf(outer)).toMatch(/^[0-9a-f]{40}$/);
  expect(commitOf(inner)).toBe('');
});
