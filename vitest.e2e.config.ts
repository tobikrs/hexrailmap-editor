import { defineConfig } from 'vitest/config';

/** Slow machines such as those of GitHub get this many times the usual time. */
const slowdown = Number(process.env['E2E_SLOWDOWN'] ?? 1);

// A configuration of its own: browser tests run separately from the unit tests.
export default defineConfig({
  test: {
    include: ['tests/e2e/**/*.test.ts'],
    testTimeout: 30_000 * slowdown,
    hookTimeout: 60_000 * slowdown,
    expect: { poll: { timeout: 1_000 * slowdown } },
    // Every file starts its own server and browser; more than four of them slow each other down.
    // `E2E_WORKERS` lowers it for smaller machines.
    maxWorkers: Number(process.env['E2E_WORKERS'] ?? 4),
  },
});
