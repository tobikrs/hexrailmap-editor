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

## Etappe 2

- **A4 zerschneidet den ganzen A3-Bogen** samt Streifen in gleich breite Teile. Titel, Legende und Kontrollstrecke verteilen sich dadurch auf die Blätter.
- **Verkleinert wird nur die Karte**, nie der Streifen. Die Kontrollstrecke misst deshalb immer 100 mm.
- **Kleinere Pläne werden nicht vergrößert**, größere auf mehrere Blätter verteilt oder auf Wunsch auf 1 × A3 bzw. 2 × A4 verkleinert. Die Ausrichtung wählt das Programm nach der kleinsten Blattzahl.
- **Schriften ganz eingebettet** (rund 0,5 MB je PDF). Mit Teileinbettung verlor `pdf-lib` bei Fira Sans einzelne Buchstaben.
- **Klebekante nur im Blattrand markiert**, nicht auf der Karte.
- **PNG mit 300 dpi**; bei sehr großen Plänen weniger, weil Browser die Bildgröße begrenzen.
- **Unterbrochene Fähren werden nicht gedruckt**, der Druckdialog weist darauf hin.

## Etappe 3

- **Hügel in Gruppen bis 15 Felder** mit Durchlässen, auch einzeln, wie im Original. Ausgewählt nach Höhenunterschied in der Umgebung, Standard 22 % der Landfelder als Ziel. Ein einzelnes eingeschlossenes Loch wird gefüllt, eine Gruppe kann dadurch etwas größer werden.
- **Kein Zufall im Generator**, deshalb gibt es keinen Startwert.
- **Schmale Seen und Inseln werden übertrieben**, damit man die Gegend erkennt, auch wenn ein Feld nur teilweise Wasser oder Land ist.
- **Seen bis 2 Felder direkt am Meer werden Meer.**
- **Sonderziele** sind wichtige Städte am Rand oder knapp außerhalb des Ausschnitts; sie stehen dann auf dem nächsten Randfeld.
- **Fähren folgen echten Linien:** zuerst Inseln mit Ort, dann Strecken, die an Land mindestens 12 Felder Umweg sparen. Eine Fahrt endet im ersten fremden Hafen.
- **Ausland:** Grenzen nach Natural Earth (faktischer Stand), mit Hinweis im Dialog. Kein Land ist vorausgewählt.
- **Quellenangaben** wörtlich nach den Vorgaben der Anbieter, bei den Höhen je nach Region. Sind sie lang, laufen sie im Druck quer unter dem ganzen Streifen.
- **Eigener schlichter Kartenstil** statt eines fertigen: Er zeigt nur, was der Generator auswertet.
- **Der Ausschnitt ist nach dem Laden fest.** Regler wirken sofort, ein anderer Ausschnitt lädt neu.
