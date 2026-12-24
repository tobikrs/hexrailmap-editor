import { defineConfig } from 'vitest/config';

// Eigene Konfiguration: Browsertests laufen getrennt von den Unit-Tests.
export default defineConfig({
  test: {
    include: ['tests/e2e/**/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // Jede Datei startet eigenen Server und Browser; mehr als vier davon bremsen sich gegenseitig.
    // `E2E_WORKERS` lowers it for smaller machines.
    maxWorkers: Number(process.env['E2E_WORKERS'] ?? 4),
  },
});
