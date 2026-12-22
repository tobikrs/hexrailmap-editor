# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Ziel

Anwendung, mit der man Dampfross-Spielpläne auf einem Hex-Raster erstellt: von Hand im Editor oder automatisch erzeugt aus der echten Landschaft eines Ortes, mit druckbarem Export.

## Stand

Etappe 0 (Fundament) ist fertig: Web-App ohne Server mit Svelte 5, TypeScript und Vite, noch ohne Editor. Plan: [`docs/plan.md`](docs/plan.md), Stand: [`docs/fortschritt.md`](docs/fortschritt.md).

## Befehle

```bash
npm run dev       # Entwicklungsserver auf http://localhost:5173
npm run check     # svelte-check
npm run test      # Unit-Tests
npm run test:e2e  # Browsertests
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

Entwicklung unter WSL2. Node 26 (über nvm), npm und `/usr/bin/chromium` sind vorhanden. Browsertests nutzen dieses Chromium über `playwright-core`, ohne Browser-Download.
