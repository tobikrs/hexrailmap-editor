import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';
import { licensePlugins } from './scripts/licenses.ts';

const licenses = licensePlugins();

export default defineConfig({
  // Relative paths: the build runs from any subfolder.
  base: './',
  plugins: [svelte(), licenses.page()],
  worker: { plugins: () => [licenses.worker()] },
  // Some tests compute whole maps; under load the usual 5 seconds are not enough.
  test: { include: ['tests/unit/**/*.test.ts'], testTimeout: 20_000 },
});
