/**
 * Collects the license texts of the packages that the build really ships and writes them to `licenses.json`,
 * which the “Über” (about) page shows.
 *
 * Shipped is what lies behind a module of a chunk or behind an asset, in the page and in its workers. Two kinds
 * of packages hide others inside: where a module has a source map (MapLibre), the map names them; where it has
 * none (fontkit), they are listed by hand in `licenses/inlined.json`. A text that a package does not bring
 * along comes from `licenses/`.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin, Rolldown } from 'vite';

type OutputBundle = Rolldown.OutputBundle;

export const LICENSE_FILE = 'licenses.json';

export interface PackageLicense {
  name: string;
  /** Empty for code that another package carries inside. */
  version: string;
  license: string;
  /** Empty if no text was found; the tests turn red then. */
  text: string;
}

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const LICENSE_NAME = /^(licen[cs]e|copying|notice)/i;

/** Folder of the package that a file belongs to, `null` outside `node_modules`. */
export function packageFolder(file: string): string | null {
  const found = /^(.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+)/.exec(file);
  return found ? found[1]! : null;
}

/** All license files of a package, else the text stored for it in `overrides`. */
export function licenseText(folder: string, name: string, overrides: string): string {
  const files = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && LICENSE_NAME.test(entry.name))
    .map((entry) => join(folder, entry.name))
    .sort();
  const stored = join(overrides, `${name.replace('/', '__')}.txt`);
  if (files.length === 0 && existsSync(stored)) files.push(stored);
  return files.map((file) => readFileSync(file, 'utf8').trim()).join('\n\n');
}

/** Packages that the source map beside a prebuilt module names. */
export function bundledInside(file: string): string[] {
  const map = `${file}.map`;
  if (!existsSync(map)) return [];
  const { sources } = JSON.parse(readFileSync(map, 'utf8')) as { sources: string[] };
  // A path may lead through several packages, when one has already bundled another.
  const names = sources.flatMap((source) =>
    [...source.matchAll(/node_modules\/((?:@[^/]+\/)?[^/]+)/g)].map((found) => found[1]!),
  );
  return [...new Set(names)].map((name) => join(ROOT, 'node_modules', name));
}

/** The list for a set of package folders, sorted by name, the app's own license first. */
export function collectLicenses(folders: Iterable<string>, root = ROOT): PackageLicense[] {
  const overrides = join(root, 'licenses');
  const inlined = JSON.parse(readFileSync(join(overrides, 'inlined.json'), 'utf8')) as Record<
    string,
    { name: string; license: string }[]
  >;
  const found = new Map<string, PackageLicense>();
  for (const folder of folders) {
    const manifest = join(folder, 'package.json');
    if (!existsSync(manifest)) {
      // Named by a source map, but not installed: the entry without a text makes the tests red.
      const name = folder.slice(folder.lastIndexOf('node_modules') + 'node_modules/'.length);
      found.set(name, { name, version: '', license: '', text: '' });
      continue;
    }
    const { name, version, license } = JSON.parse(readFileSync(manifest, 'utf8')) as {
      name: string;
      version: string;
      license?: string;
    };
    found.set(`${name}@${version}`, {
      name,
      version,
      license: license ?? '',
      text: licenseText(folder, name, overrides),
    });
    for (const inner of inlined[name] ?? []) {
      const file = join(overrides, name.split('/')[1] ?? name, `${inner.name}.txt`);
      found.set(`${inner.name} in ${name}`, {
        name: `${inner.name} (in ${name})`,
        version: '',
        license: inner.license,
        text: existsSync(file) ? readFileSync(file, 'utf8').trim() : '',
      });
    }
  }
  const own = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { name: string; license: string };
  return [
    { name: 'HexRailMap Editor', version: '', license: own.license, text: readFileSync(join(root, 'LICENSE'), 'utf8') },
    ...[...found.values()].sort((a, b) => a.name.localeCompare(b.name, 'en')),
  ];
}

/**
 * `plugin()` belongs into the plugins of the page and into those of the workers: each build notes what it
 * ships, the page's build, which ends last, writes the list.
 */
export function licensePlugins(): { page: () => Plugin; worker: () => Plugin } {
  const shipped = new Set<string>();
  const note = (file: string): void => {
    const path = file.split('?')[0]!;
    // Code that the build tools add on their own, such as the preload helper.
    const tool = /^\0(vite|rolldown)\b/.exec(path)?.[1] ?? (path.startsWith('rolldown:') ? 'rolldown' : null);
    const folder = tool ? join(ROOT, 'node_modules', tool) : packageFolder(path);
    if (!folder || !existsSync(join(folder, 'package.json'))) return;
    shipped.add(folder);
    for (const inner of bundledInside(path)) shipped.add(inner);
  };
  const noteAll = (bundle: OutputBundle): void => {
    for (const output of Object.values(bundle)) {
      if (output.type === 'chunk') output.moduleIds.forEach(note);
      else output.originalFileNames.forEach((name) => note(join(ROOT, name)));
    }
  };
  const worker = (): Plugin => ({ name: 'licenses-note', generateBundle: (_, bundle) => noteAll(bundle) });
  const page = (): Plugin => ({
    name: 'licenses',
    generateBundle(_, bundle) {
      noteAll(bundle);
      const list = collectLicenses(shipped);
      for (const { name, text } of list) if (!text) this.warn(`Kein Lizenztext für ${name}`);
      this.emitFile({ type: 'asset', fileName: LICENSE_FILE, source: JSON.stringify(list) });
    },
    // The development server has no build to look at: it lists what `package.json` names and what that needs.
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url?.split('?')[0] !== `/${LICENSE_FILE}`) return next();
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify(collectLicenses(dependencyFolders())));
      });
    },
  });
  return { page, worker };
}

/** Dependencies of `package.json` and, from them, everything they need; plus Svelte, whose runtime ships. */
function dependencyFolders(): string[] {
  const read = (folder: string) =>
    JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as { dependencies?: Record<string, string> };
  const found = new Set<string>();
  const add = (name: string, from: string): void => {
    for (let folder = from; folder.startsWith(dirname(ROOT)); folder = dirname(folder)) {
      const candidate = join(folder, 'node_modules', name);
      if (!existsSync(join(candidate, 'package.json'))) continue;
      if (found.has(candidate)) return;
      found.add(candidate);
      for (const needed of Object.keys(read(candidate).dependencies ?? {})) add(needed, candidate);
      return;
    }
  };
  for (const name of Object.keys(read(ROOT).dependencies ?? {})) add(name, ROOT);
  found.add(join(ROOT, 'node_modules', 'svelte'));
  return [...found];
}
