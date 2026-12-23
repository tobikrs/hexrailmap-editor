# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Ziel

Anwendung, mit der man Dampfross-Spielpläne auf einem Hex-Raster erstellt: von Hand im Editor oder automatisch erzeugt aus der echten Landschaft eines Ortes, mit druckbarem Export.

## Stand

Etappe 1 (Editor), 2 (Druck) und 3 (Generator) sind fertig, als Nächstes kommt Etappe 4. Plan: [`docs/plan.md`](docs/plan.md), Stand und Schnittstellen: [`docs/fortschritt.md`](docs/fortschritt.md).

## Aufbau

- `src/core/`: Hex-Geometrie, Plan, Befehle, Verlauf, Fähren, Nummern, Plandatei. Ohne Svelte und Browser.
- `src/render/`: `scene.ts` erzeugt aus dem Plan Formen in Millimetern, `sheet.ts` ergänzt Legende und Kontrollstrecke, `tiling.ts` teilt auf Blätter auf. `svg.ts` und `pdf.ts` geben Formen nur aus. Ohne Svelte und Browser.
- `src/geo/`: Kartendaten laden und lesen, Projektion, Quellenangaben. `generate/` macht daraus den Plan. Ohne Svelte und Browser, `generate/` auch ohne Netz; Abruf kommt über `Services` von außen.
- `src/ui/`: Svelte-Oberfläche; `editor.svelte.ts` hält den Zustand, `pointer.ts` die Werkzeuge.
- `tests/fixtures/beispiel.dampfross.json`: gemeinsamer Testplan, erzeugt mit `node scripts/beispielplan.ts`.

## Regeln

- Der Plan ist unveränderlich. Änderungen laufen nur als `Command` über `History` bzw. `Editor.run`.
- Felder mit der Spitze nach oben, 12 mm von Kante zu Kante, nur diese Ausrichtung.
- Kartenstil wie das Original: alles gerade entlang der Feldkanten, Flachland weiß, keine Glättung.
- Baukosten stehen nur in `src/core/rules.ts`.
- `src/render/font-metrics.json` entsteht mit `node scripts/font-metrics.mjs`, nicht von Hand ändern.

## Befehle

```bash
npm run dev       # Entwicklungsserver auf http://localhost:5173
npm run check     # svelte-check
npm run test      # Unit-Tests
npm run test:e2e  # Browsertests
npm run test:live # Prüfung gegen die echten Kartendienste, braucht Netz
npm run build     # Build nach dist/
npm run verify    # alles nacheinander, vor jedem Commit
```

## Dokumente

- [`docs/anforderungen.md`](docs/anforderungen.md): was das Tool können soll. Vor jeder Planung oder Umsetzung lesen.
- [`docs/offene-fragen.md`](docs/offene-fragen.md): noch nicht entschiedene Punkte. Nicht stillschweigend selbst festlegen; Entscheidungen dort bzw. in den Anforderungen nachtragen.
- [`docs/plan.md`](docs/plan.md): freigegebener Plan mit Etappen und verbindlichen Regeln.
- [`docs/fortschritt.md`](docs/fortschritt.md): erledigte Etappen, Eigenheiten, offene Punkte.
- [`docs/entscheidungen.md`](docs/entscheidungen.md): selbst getroffene Entscheidungen.

## Alter Prototyp

[tobikrs/dampfross-map-generator](https://github.com/tobikrs/dampfross-map-generator) (letzter Push Februar 2021): Vue 2, Vuetify 2, `hexapi`, Pug. Zeichnet ein Raster aus "flat"-Hexfeldern mit Koordinaten auf ein Canvas; Geländetypen, Flüsse, Kartendaten und Export fehlen. Als Referenz gedacht, er legt den Stack der Neuentwicklung nicht fest.

## Umgebung

Entwicklung unter WSL2. Node 26 (über nvm), npm und `/usr/bin/chromium` sind vorhanden, ebenso `pdfinfo`, `pdffonts`, `pdftotext` und `pdftoppm`, mit denen die Tests PDFs nachmessen. Browsertests nutzen dieses Chromium über `playwright-core`, ohne Browser-Download.
