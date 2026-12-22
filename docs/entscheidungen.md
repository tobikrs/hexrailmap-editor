# Entscheidungen

Während der Umsetzung selbst getroffen. Die Vorgaben stehen in [`plan.md`](plan.md).

## Etappe 0

- **`@sveltejs/ts-content-mapper` zusätzlich installiert:** ohne ihn prüft TypeScript 7 keine `.svelte`-Dateien. Offizielles Svelte-Paket.
- **Browsertests mit Vitest** statt eines zweiten Testläufers, eigene Konfiguration `vitest.e2e.config.ts`.
- **e2e gegen den Entwicklungsserver**, nicht gegen `dist/`. Den Build deckt `verify` separat ab; er wird nicht im Browser getestet.
- **Zusätzliche strenge TypeScript-Optionen**, u. a. `noUncheckedIndexedAccess` und `exactOptionalPropertyTypes`.
