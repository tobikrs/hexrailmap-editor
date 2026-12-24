/** Version and commit that the build writes into the app. */
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/**
 * The commit that `folder` is checked out at; empty if it is not a checkout of its own, for instance a
 * downloaded archive, or if Git is missing.
 */
export function commitOf(folder: string): string {
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', folder, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    // An archive unpacked inside another repository must not take over that one's commit.
    if (realpathSync(git('rev-parse', '--show-toplevel')) !== realpathSync(folder)) return '';
    return git('rev-parse', 'HEAD');
  } catch {
    return '';
  }
}

export function buildConstants(folder: string = ROOT): Record<'__APP_VERSION__' | '__APP_COMMIT__', string> {
  const { version } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as { version: string };
  return { __APP_VERSION__: JSON.stringify(version), __APP_COMMIT__: JSON.stringify(commitOf(folder)) };
}
