# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Ziel

Anwendung, mit der man Dampfross-Spielpläne auf einem Hex-Raster erstellt: von Hand im Editor oder automatisch erzeugt aus der echten Landschaft eines Ortes, mit druckbarem Export.

## Stand

Noch kein Code, kein Detailplan, kein Technik-Stack. Als Nächstes folgt eine eigene Planungssitzung. Build-, Lint- und Testbefehle werden hier ergänzt, sobald es sie gibt.

## Dokumente

- [`docs/anforderungen.md`](docs/anforderungen.md): was das Tool können soll. Vor jeder Planung oder Umsetzung lesen.
- [`docs/offene-fragen.md`](docs/offene-fragen.md): noch nicht entschiedene Punkte. Nicht stillschweigend selbst festlegen; Entscheidungen dort bzw. in den Anforderungen nachtragen.

## Alter Prototyp

[tobikrs/dampfross-map-generator](https://github.com/tobikrs/dampfross-map-generator) (letzter Push Februar 2021): Vue 2, Vuetify 2, `hexapi`, Pug. Zeichnet ein Raster aus "flat"-Hexfeldern mit Koordinaten auf ein Canvas; Geländetypen, Flüsse, Kartendaten und Export fehlen. Als Referenz gedacht, er legt den Stack der Neuentwicklung nicht fest.

## Umgebung

Entwicklung unter WSL2. `node` war bei der Initialisierung (Dezember 2026) in der Shell von Claude Code nicht zu finden; vor dem Aufsetzen eines JavaScript-Projekts prüfen.
