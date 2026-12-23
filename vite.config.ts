import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative Pfade: der Build läuft aus jedem Unterordner.
  base: './',
  plugins: [svelte()],
  // Manche Tests berechnen ganze Karten; unter Last reichen die üblichen 5 Sekunden nicht.
  test: { include: ['tests/unit/**/*.test.ts'], testTimeout: 20_000 },
});
