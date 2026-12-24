# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Ziel

Anwendung, mit der man Dampfross-Spielpläne auf einem Hex-Raster erstellt: von Hand im Editor oder automatisch erzeugt aus der echten Landschaft eines Ortes, mit druckbarem Export.

Dokumentation wird auf Deutsch geschrieben.

## Stand

Editor, Druck, Generator, Spielbarkeits-Check, Beiblatt, Beispiele und Kartenmodus mit Reglern, Heimatland und Plangröße sind fertig. Der Kartenmodus ist der einzige Weg zu Plänen aus echter Landschaft. Schnittstellen und bekannte Schwächen: [`docs/architektur.md`](docs/architektur.md), Anleitung für den Nutzer: [`README.md`](README.md). Was als Nächstes ansteht, steht außerhalb des Repositorys, siehe [„Planungsdokumente“](#planungsdokumente).

## Aufbau

- `src/core/`: Hex-Geometrie, Plan, Befehle, Verlauf, Fähren, Nummern, Spielbarkeits-Check (`check.ts`), Plandatei. Ohne Svelte und Browser.
- `src/render/`: `scene.ts` erzeugt aus dem Plan Formen in Millimetern, `sheet.ts` ergänzt Legende, Kontrollstrecke und Beiblatt, `tiling.ts` teilt auf Blätter auf. `svg.ts` und `pdf.ts` geben Formen nur aus. Ohne Svelte und Browser.
- `src/geo/`: Kartendaten laden und lesen, Projektion, Quellenangaben. `generate/` macht daraus den Plan, `live/` rechnet die Vorschau des Kartenmodus in Blöcken. Ohne Svelte und Browser, `generate/` auch ohne Netz; Abruf kommt über `Services` von außen.
- `src/ui/`: Svelte-Oberfläche; `editor.svelte.ts` hält den Zustand, `pointer.ts` die Werkzeuge.
- `tests/fixtures/beispiel.dampfross.json`: gemeinsamer Testplan, erzeugt mit `node scripts/beispielplan.ts`.
- `beispiele/`: drei Pläne mit PDF, erzeugt mit `node scripts/beispiele.ts`; die App lädt die JSON-Dateien über „Beispiel öffnen“.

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

## GitHub

Privates Repository `dampfross-map-editor`. Es entstand am 23.12.2026 aus dem Ordner `map-editor/` eines größeren lokalen Repositorys; die Commits wurden dabei umgerechnet und haben neue Kennungen.

- **`main` auf GitHub ist immer der aktuelle, geprüfte Stand.** Wer `main` ändert, lädt es sofort hoch.
- **Features entstehen auf `ai/<thema>` und bleiben lokal, bis die Etappe fertig ist.** Dann Branch hochladen und PR anlegen: bereit zum Review, wenn `npm run verify` grün ist und die Doku stimmt, sonst als Entwurf mit einer Liste, was fehlt.
- **Zusammenführen entscheidet der Nutzer.** Kein Force-Push, keine Branches löschen, Sichtbarkeit nicht ändern.
- **Jeder Pull Request** durchläuft auf GitHub dieselben Prüfungen wie `npm run verify`. Rot wird nicht zusammengeführt.
- **Vor jedem Hochladen** auf Geheimnisse, private Daten und große Dateien prüfen.

## Sitzungen, Agenten, Modelle

Gespart wird zuerst am Kontext und Denkaufwand, dann am Modell; die Abnahme bleibt gleich.

- Neue Sitzung an Etappengrenzen, beim Themenwechsel oder über rund 150.000 Tokens, nie mitten in einer Fehlersuche. Es schreibt immer nur eine.
- Agenten nur für viel Lesen mit knapper Antwort (Haiku) oder abgegrenzte, testbare Module ab etwa 15 Schritten (Sonnet). Keine parallelen Teams.
- Opus: Architektur, Geometrie, Generator, Fehlersuche, Karten beurteilen. Sonnet: klar beschriebene Module mit Test. Haiku schreibt keinen Anwendungscode.
- Scheitert Sonnet zweimal am selben Punkt, übernimmt Opus. Kein Commit von Agenten-Arbeit ohne grüne Tests und Durchsicht.

## Dokumente

- [`docs/anforderungen.md`](docs/anforderungen.md): was das Tool können soll. Vor jeder Planung oder Umsetzung lesen.
- [`docs/architektur.md`](docs/architektur.md): Schnittstellen, Regeln im Modell, Skripte, bekannte Schwächen. Bei Änderungen am Code mitpflegen.
- [`docs/entscheidungen.md`](docs/entscheidungen.md): getroffene Entscheidungen mit Begründung.

## Planungsdokumente

**Pläne, Fortschritt, offene Fragen und Notizen werden nie eingecheckt.** Sie liegen außerhalb dieses Repositorys in `~/dev/games/dampfross/planung/`, Einstieg ist die `README.md` dort.

- Vor der Arbeit an einer Etappe den zugehörigen Plan lesen, danach dort den Fortschritt nachtragen. Der Ordner gilt für alle Worktrees gemeinsam.
- Was dauerhaft gilt, kommt hierher: Schnittstellen und Schwächen nach `docs/architektur.md`, Entscheidungen nach `docs/entscheidungen.md`.
- Offene Punkte nicht stillschweigend selbst festlegen, sondern in `offene-fragen.md` nachtragen.
- In eingecheckten Dateien und Commit-Texten stehen keine Namen, wörtlichen Zitate oder Angaben zu Konten, Tarifen und Kosten. Statt eines Namens „Nutzer“ schreiben.

## Alter Prototyp

[tobikrs/dampfross-map-generator](https://github.com/tobikrs/dampfross-map-generator) (letzter Push Februar 2021): Vue 2, Vuetify 2, `hexapi`, Pug. Zeichnet ein Raster aus "flat"-Hexfeldern mit Koordinaten auf ein Canvas; Geländetypen, Flüsse, Kartendaten und Export fehlen. Als Referenz gedacht, er legt den Stack der Neuentwicklung nicht fest.

## Umgebung

Entwicklung unter WSL2. Node 26 (über nvm), npm und `/usr/bin/chromium` sind vorhanden, ebenso `pdfinfo`, `pdffonts`, `pdftotext` und `pdftoppm`, mit denen die Tests PDFs nachmessen. Browsertests nutzen dieses Chromium über `playwright-core`, ohne Browser-Download.
