import { defineConfig } from 'vitest/config';

// Eigene Konfiguration: Browsertests laufen getrennt von den Unit-Tests.
export default defineConfig({
  test: {
    include: ['tests/e2e/**/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
