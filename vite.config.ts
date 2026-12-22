import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative Pfade: der Build läuft aus jedem Unterordner.
  base: './',
  plugins: [svelte()],
  test: { include: ['tests/unit/**/*.test.ts'] },
});
