# Dampfross Map-Editor

Spielpläne für Dampfross (Railway Rivals) zeichnen, aus echter Geografie erzeugen und drucken. Die App läuft nur im Browser, ohne Server und ohne Konto.

## Starten

Voraussetzung: Node 26.

```bash
cd map-editor
npm install
npm run dev
```

Dann im Windows-Browser `http://localhost:5173` öffnen. Beenden mit `Strg + C` im Terminal.

## Rundgang

### Ansehen

„Beispiel öffnen“ lädt Deutschland, die Nordseeküste oder die Schweiz. Dieselben Pläne liegen samt PDF in [`beispiele/`](beispiele/).

### Erzeugen

1. „Erzeugen“ (Taste G) öffnet die echte Karte.
2. Ort suchen, dann die Karte so verschieben und zoomen, dass der Rahmen das Spielgebiet zeigt.
3. Auf Wunsch „Ausland abgrenzen“ und die Heimatländer wählen.
4. „Plan erzeugen“, mit den Reglern für Hügel, Flüsse und Ortsnummern nachstellen.
5. „In den Editor übernehmen“.

Suche und Erzeugen brauchen Internet, alles andere nicht.

### Bearbeiten

- Links die Werkzeuge: Gelände malen und füllen, Flüsse entlang der Kanten ziehen, Orte und Sonderziele setzen, Fähren zwischen zwei Küstenfeldern anlegen, radieren.
- Rechts die Ortsliste und die Angaben zum gewählten Ort. Große Städte können bis zu drei Würfelnummern tragen. „Neu nummerieren“ vergibt 11–66 nach Gegenden.
- „Prüfung“ rechts oben nennt, was dem Spielen im Weg steht, etwa fehlende Nummern oder unerreichbare Orte. Ein Klick auf einen Befund springt zur Stelle.
- Rückgängig mit `Strg + Z`. Alle Kürzel unter „Tastenkürzel“.

### Speichern

Die App sichert laufend im Browser. „Speichern“ (`Strg + S`) legt eine Datei `*.dampfross.json` im Download-Ordner ab. Zum Weitergeben und als Sicherung die Datei nehmen: Die Browser-Sicherung verschwindet, wenn die Browserdaten gelöscht werden. „Öffnen“ lädt die Datei wieder.

### Drucken

1. „Drucken“ (`Strg + P`), Papier wählen: A3, A4 auf 3 Blättern oder verkleinert auf 2.
2. „Mit Beiblatt“ hängt eine A4-Seite mit Ortsliste, Baukosten und Legende an.
3. „PDF speichern“ und die Datei öffnen.
4. Im Druckfenster **„Tatsächliche Größe“** oder 100 % einstellen, nicht „An Seite anpassen“.
5. Kontrollstrecke nachmessen: Sie muss 100 mm lang sein, ein Feld misst dann 12 mm (verkleinert etwas weniger).

A4-Blätter an den Schnittmarken beschneiden und auf die markierte Klebekante kleben; die Reihenfolge steht unten auf jedem Blatt. Kommt das Beiblatt mit A3 in dieselbe Datei, braucht der Drucker beide Formate. Sonst die Seiten einzeln drucken.

## Weiteres

Baukosten stehen in `src/core/rules.ts` und folgen den englischen Railway-Rivals-Regeln. Weicht das eigene Regelheft ab, dort ändern. Aufbau und Befehle für die Entwicklung: [`CLAUDE.md`](CLAUDE.md).
