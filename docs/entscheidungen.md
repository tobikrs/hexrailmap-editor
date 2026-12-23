# Entscheidungen

Während der Umsetzung selbst getroffen. Die Vorgaben stehen in [`plan.md`](plan.md).

## Etappe 0

- **`@sveltejs/ts-content-mapper` zusätzlich installiert:** ohne ihn prüft TypeScript 7 keine `.svelte`-Dateien. Offizielles Svelte-Paket.
- **Browsertests mit Vitest** statt eines zweiten Testläufers, eigene Konfiguration `vitest.e2e.config.ts`.
- **e2e gegen den Entwicklungsserver**, nicht gegen `dist/`. Den Build deckt `verify` separat ab; er wird nicht im Browser getestet.
- **Zusätzliche strenge TypeScript-Optionen**, u. a. `noUncheckedIndexedAccess` und `exactOptionalPropertyTypes`.

## Etappe 1

### Vom Nutzer am 23.12.2026 geändert

- **Kartenstil:** geradlinig und feldgenau wie der Original-Spielplan statt „weich gezeichnet“. Flachland und Ausland weiß, Hügel orangebraun mit Kontur und Schraffen, Wasser blau mit Wellenlinien, Flüsse und rote Grenze gerade auf den Feldkanten, Orte als rote Sechseckringe mit Namen in Großbuchstaben, Schiffssymbol statt Anker, Feldkoordinaten, blauer Rahmen.
- **Ausrichtung:** Sechsecke mit der Spitze nach oben statt flacher Oberseite. Standardplan 32 × 24 Felder (390 × 252,9 mm) statt 38 × 21. Pläne im alten Raster (Format 1) werden abgelehnt, nicht umgerechnet.

### Selbst entschieden

- **Eine Nummer je Ort.** Das Original kennt Orte mit mehreren Nummern; das Datenmodell sieht das nicht vor.
- **Seen heller als das Meer**, weiße Fährlinien mit dunklem Saum, damit sie auch über Land zu sehen sind.
- **ß wird auf der Karte zu ẞ**, nicht zu SS.
- **Sonderziele heißen S1–S6** und sind gefüllte rote Sechsecke. So sind sie nicht mit Würfelnummern zu verwechseln.
- **Feldkoordinaten:** Buchstabe für die Reihe, Zahl für die Spalte (C5).
- **Vergebene Nummer wählen tauscht** die Nummern beider Orte, doppelte Nummern entstehen nicht.
- **Neuer Plan und Datei öffnen sind rückgängig zu machen**, deshalb gibt es keine Warnabfrage.
- **Der Radierer löscht Orte, Flüsse und Fähren, kein Gelände.** Gelände ändert der Pinsel.
- **Mausrad zoomt, Trackpad verschiebt**, Spreizen zoomt.
- **Schrift Fira Sans** (OFL) aus `@expo-google-fonts/fira-sans`, weil das Paket TTF-Dateien enthält.
