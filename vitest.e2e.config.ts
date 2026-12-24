import { defineConfig } from 'vitest/config';

/** Slow machines such as those of GitHub get this many times the usual time. */
const slowdown = Number(process.env['E2E_SLOWDOWN'] ?? 1);

// Eigene Konfiguration: Browsertests laufen getrennt von den Unit-Tests.
export default defineConfig({
  test: {
    include: ['tests/e2e/**/*.test.ts'],
    testTimeout: 30_000 * slowdown,
    hookTimeout: 60_000 * slowdown,
    expect: { poll: { timeout: 1_000 * slowdown } },
    // Jede Datei startet eigenen Server und Browser; mehr als vier davon bremsen sich gegenseitig.
    // `E2E_WORKERS` lowers it for smaller machines.
    maxWorkers: Number(process.env['E2E_WORKERS'] ?? 4),
  },
});
