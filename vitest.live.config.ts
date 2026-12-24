import { defineConfig } from 'vitest/config';

// Checks against the real map services. Needs network and therefore is not part of `verify`.
export default defineConfig({
  test: { include: ['tests/live/**/*.test.ts'], testTimeout: 60_000, hookTimeout: 60_000 },
});
