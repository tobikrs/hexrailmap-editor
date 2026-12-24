/** What the app says about its own version, and where on GitHub that state can be found. */
import { REPOSITORY_URL } from '../geo/services.ts';

export interface VersionInfo {
  label: string;
  /** For reports: tells development states apart. */
  id: string;
  /** The source code of exactly this state. */
  source: string;
  /** What changed in this version; `null` without a release. */
  changes: string | null;
}

export function versionInfo(version: string, commit: string, release: boolean): VersionInfo {
  if (release) {
    const tag = `v${version}`;
    return {
      label: `Version ${version}`,
      id: version,
      source: `${REPOSITORY_URL}/tree/${tag}`,
      changes: `${REPOSITORY_URL}/releases/tag/${tag}`,
    };
  }
  return {
    label: 'Entwicklungsstand',
    id: commit ? `development ${commit.slice(0, 7)}` : 'development',
    source: commit ? `${REPOSITORY_URL}/tree/${commit}` : REPOSITORY_URL,
    changes: null,
  };
}

/** The running app. Only a build with `VITE_RELEASE=1` is a release. */
export const VERSION = versionInfo(__APP_VERSION__, __APP_COMMIT__, import.meta.env.VITE_RELEASE === '1');
