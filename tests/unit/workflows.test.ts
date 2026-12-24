/** Guards of the GitHub workflows that a slip of the pen could remove unnoticed. */
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const folder = new URL('../../.github/workflows/', import.meta.url);
const files = readdirSync(folder).map((name) => ({ name, text: readFileSync(new URL(name, folder), 'utf8') }));
const main = files.find(({ name }) => name === 'main.yml')!.text;
/** The lines of one job, from its key to the next one. */
const job = (name: string) => new RegExp(`^  ${name}:\\n((?:    .*\\n|\\n)+)`, 'm').exec(main)![1]!;

test('every foreign action is pinned to a commit', () => {
  const used = files.flatMap(({ text }) => [...text.matchAll(/uses: (\S+)/g)].map((found) => found[1]!));
  expect(used.length).toBeGreaterThan(5);
  expect(used.filter((action) => !action.startsWith('./') && !/@[0-9a-f]{40}$/.test(action))).toEqual([]);
});

test('a release needs green checks, the switch and the public repository', () => {
  expect(job('release')).toContain('needs: verify');
  expect(job('release')).toContain("if: vars.RELEASE_ENABLED == 'true' && github.repository == 'tobikrs/hexrailmap-editor'");
  // Nothing is built or put online without a release.
  expect(job('build')).toContain("if: needs.release.outputs.created == 'true'");
  expect(job('deploy')).toContain('needs: build');
});

test('secrets reach only the build of a release', () => {
  expect(files.filter(({ name, text }) => name !== 'main.yml' && text.includes('secrets.')).map(({ name }) => name)).toEqual([]);
  expect(main.match(/secrets\./g)).toHaveLength(job('build').match(/secrets\./g)!.length);
});

/** The script of the check, run by the shell as on GitHub. */
const script = files
  .find(({ name }) => name === 'title.yml')!
  .text.split(/^ +run: \|\n/m)[1]!
  .replace(/^ {10}/gm, '');
test.each([
  ['fix: keep ferries when turning the plan', 0],
  ['feat!: new file format', 0],
  ['feat(print): A0', 0],
  ['chore: version 1.1.0', 0],
  ['Keep ferries', 1],
  ['fix:keep ferries', 1],
  ['Fix: keep ferries', 1],
  ['feature: A0', 1],
  // A title is never run as a command.
  ['$(exit 0) `true`; fix: x', 1],
])('title “%s” ends with %i', (title, code) => {
  const { status } = spawnSync('bash', ['-e', '-c', script], { env: { ...process.env, TITLE: title } });
  expect(status).toBe(code);
});
