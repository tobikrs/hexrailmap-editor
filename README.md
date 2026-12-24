# Dampfross Map-Editor

Spielpläne für Dampfross (Railway Rivals) zeichnen, aus echter Geografie erzeugen und drucken. Die App läuft nur im Browser, ohne Server und ohne Konto.

## Starten

Voraussetzung: Node 26. Im Ordner dieses Repositorys:

```bash
npm install
npm run dev
```

Dann im Windows-Browser `http://localhost:5173` öffnen. Beenden mit `Strg + C` im Terminal.

## Rundgang

### Beginnen

Beim ersten Start einen Ort eintippen, dann sucht ihn der Generator auf der echten Karte. Oder einen der drei Wege wählen: „Plan aus echter Landschaft“, „Leerer Plan“ und „Beispiel öffnen“. Danach öffnet die App immer den zuletzt bearbeiteten Plan. Neue Pläne, Dateien und Beispiele gibt es jederzeit im Menü „Datei“ oben links.

### Ansehen

„Datei“ > „Beispiel öffnen“ lädt Deutschland (A3 hoch), die Nordseeküste oder die Schweiz (beide A3 quer). Dieselben Pläne liegen samt PDF in [`beispiele/`](beispiele/).

### Aus echter Landschaft

„Echte Landschaft“ (Taste K) zeigt die Welt im Vollbild: Der blaue Rahmen steht fest, darunter liegt die Landschaft. Liegt der Plan schon auf der Karte, heißt der Knopf „Ausschnitt ändern“ und öffnet genau an seiner Stelle mit seinen Einstellungen. Im Menü „Datei“ führt „Neuer Plan aus Landschaft“ gleich in die Ortssuche.

- Oben einen Ort suchen, mit der Maus ziehen, mit dem Mausrad oder den Knöpfen zoomen.
- Unter „Größe“ wählst du A3, A2, A1 oder „Eigene“, jeweils quer oder hoch; A3 quer ist die Vorgabe. Mitte und Zoomstufe bleiben beim Wechsel. Ist ein gesuchtes Gebiet deutlich höher oder breiter als der Rahmen, bietet die App das andere Format an.
- Nah dran (unter 15 km je Feld) zeigt eine Übersichtskarte unten links, wo der Rahmen liegt. Sie lässt sich ausblenden.
- Links stehen Größe, Regler für Hügel, Flüsse und Ortsnummern und „Weitere Städte als rote Punkte“. 100 % ist die übliche Menge; wie viele Hügel es werden, bestimmt das Gelände.
- „Ausland abgrenzen“ und ein oder mehrere Heimatländer wählen: Um sie liegt eine rote Grenze. Die Sonderziele an der Grenze heißen nach wichtigen Städten der Nachbarländer oder nach den Ländern selbst.
- Gelände und Flüsse erscheinen sofort. Orte, Fähren und Sonderziele kommen dazu, sobald die Karte ruht.
- „Neuen Plan anlegen“ oder „Ausschnitt übernehmen“ ersetzt den Plan, `Strg + Z` holt den alten zurück. „Abbrechen“ oder `Esc` lässt alles, wie es war.
- Tastatur: Pfeile verschieben (mit Umschalt weiter), `+` und `-` zoomen, `0` springt zum Anfang, `/` sucht, Eingabetaste übernimmt.
- Woher die Daten stammen, zeigt „Alle Quellen“ unten rechts.

Danach blendet der Regler „Echte Karte“ unten rechts im Editor die Landschaft hinter dem Plan ein. Suche und Kartenmodus brauchen Internet, alles andere nicht.

### Bearbeiten

- Links die Werkzeuge: Gelände malen und füllen, Flüsse und Grenzen entlang der Kanten ziehen, Orte, Sonderziele und Städte ohne Nummer (rote Punkte) setzen, Fähren zwischen zwei Küstenfeldern anlegen. Der Radierer entfernt Eingezeichnetes und macht Gelände wieder zu Flachland. Unter dem Zeiger zeigt die Karte, was der Klick trifft.
- Über eine Grenze (Werkzeug „Grenze“, Taste L) wird nicht gebaut. Riegelt sie zusammen mit Wasser und Kartenrand ein Gebiet ab, ist es unerreichbar, und die Prüfung nennt die Orte darin; eine offene Linie trennt nichts ab. Fluss und Grenze dürfen auf derselben Kante liegen.
- Der blasse Streifen am Kartenrand gehört nicht zum Spiel. Er übernimmt das Gelände der Nachbarfelder; mit Pinsel, Füllen und Radierer lässt er sich ändern. Grenzen lassen sich auch dort ziehen und radieren.
- Oben in der Mitte steht immer der nächste Schritt, etwa „Zweiten Hafen anklicken“.
- Dasselbe Feld ist die Suche: anklicken oder Taste `/`, dann ein Stichwort wie „Meer“, „Berlin“ oder „drucken“ eintippen und die Eingabetaste drücken. Leer zeigt es, was sich als Nächstes anbietet.
- Wer einen Ort oder eine Fähre auswählt, bekommt daneben die Angaben dazu. Große Städte können bis zu drei Würfelnummern tragen.
- Rechts stehen Ausschnitt ändern bzw. Echte Landschaft, Ortsliste, Prüfung, Speichern und Drucken, darunter Zoom und „Echte Karte“.
- „Ortsliste“ zeigt alle Orte nach Nummern. „Neu nummerieren“ darunter vergibt 11–66 nach Gegenden. Wer einem Ort eine vergebene Nummer gibt, nimmt sie dem anderen weg; frei gewordene Nummern zeigt die Liste.
- „Prüfung“ nennt, was dem Spielen im Weg steht, etwa fehlende Nummern oder unerreichbare Orte. Ein Klick auf einen Befund springt zur Stelle.
- Rückgängig mit `Strg + Z`. Alle Kürzel zeigt das Fragezeichen oben rechts (Taste `?`).

### Speichern

Die App sichert laufend im Browser. „Speichern“ (`Strg + S`) legt eine Datei `*.dampfross.json` im Download-Ordner ab. Zum Weitergeben und als Sicherung die Datei nehmen: Die Browser-Sicherung verschwindet, wenn die Browserdaten gelöscht werden. „Datei“ > „Datei öffnen“ (`Strg + O`) lädt die Datei wieder, ebenso das Ziehen ins Fenster.

Ein neuer Plan, eine Datei oder ein Beispiel ersetzt den Plan im Editor ohne Rückfrage. Der bisherige geht nicht verloren: „Datei“ > „Frühere Pläne“ zeigt die letzten zehn. Den Editor am besten nur in einem Fenster öffnen, gesichert wird immer nur der letzte Stand.

### Drucken

1. „Drucken“ (`Strg + P`), Papier wählen: A3, A4 auf 3 Blättern oder verkleinert auf 2. Passt der Plan nicht auf A3, steht zuerst A2 oder A1 als ein Bogen für die Druckerei. Die Vorschau zeigt die fertigen Seiten.
2. „Mit Beiblatt“ hängt eine A4-Seite mit Ortsliste, Baukosten und Legende an.
3. „PDF speichern“ und die Datei öffnen.
4. Im Druckfenster **„Tatsächliche Größe“** oder 100 % einstellen, nicht „An Seite anpassen“.
5. Kontrollstrecke nachmessen: Sie muss 100 mm lang sein, ein Feld misst dann 12 mm (verkleinert etwas weniger).

A4-Blätter an den Schnittmarken beschneiden und auf die markierte Klebekante kleben; die Reihenfolge steht unten auf jedem Blatt. Kommt das Beiblatt mit A3 in dieselbe Datei, braucht der Drucker beide Formate. Sonst die Seiten einzeln drucken.

## Weiteres

Baukosten stehen in `src/core/rules.ts` und folgen den englischen Railway-Rivals-Regeln. Weicht das eigene Regelheft ab, dort ändern. Aufbau und Befehle für die Entwicklung: [`CLAUDE.md`](CLAUDE.md).
