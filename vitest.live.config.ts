import { defineConfig } from 'vitest/config';

// Prüfung gegen die echten Kartendienste. Braucht Netz und gehört deshalb nicht zu `verify`.
export default defineConfig({
  test: { include: ['tests/live/**/*.test.ts'], testTimeout: 60_000, hookTimeout: 60_000 },
});
