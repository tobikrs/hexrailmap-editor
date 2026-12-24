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
- „Ortsliste“ zeigt alle Orte nach Nummern. „Neu nummerieren“ darunter vergibt die Nummern der [Würfel](#würfel) neu nach Gegenden. Wer einem Ort eine vergebene Nummer gibt, nimmt sie dem anderen weg; frei gewordene Nummern zeigt die Liste.
- „Prüfung“ nennt, was dem Spielen im Weg steht, etwa doppelte Nummern oder unerreichbare Orte; freie Nummern sind nur ein Hinweis. Ein Klick auf einen Befund springt zur Stelle.
- Rückgängig mit `Strg + Z`. Alle Kürzel zeigt das Fragezeichen oben rechts (Taste `?`).

### Würfel

Neue Pläne spielt man mit zwei W6, also mit den Ortsnummern 11 bis 66. Wer andere Würfel nimmt, klickt neben „Würfel“ auf „Ändern“, im Kartenmodus über dem Regler „Ortsnummern“, im Editor unten in der Ortsliste.

- Mit Plus und Minus stellst du ein, wie viele W4, W6, W8 und W10 ihr verwendet: zwei oder drei Würfel. Jeder liefert eine Stelle der Nummer, bei drei Würfeln zählt der erste nur halb.
- Darunter stehen sofort die Obergrenze, der Nummernbereich, ein Beispielwurf und ob so viele Nummern zum Format passen. Der Hinweis sperrt nichts.
- Im Kartenmodus wird der Plan neu gerechnet. Stand „Ortsnummern“ am Anschlag, bleibt der Regler dort. Über ihm steht, wie viele Nummern wirklich vergeben sind.
- Im Editor wählst du, was mit vergebenen Nummern geschieht: „Behalten“ oder „Neu verteilen“. Fallen dabei Nummern weg, nennt das Panel vorher die betroffenen Orte. Orte, Gelände und Handarbeit bleiben, ein `Strg + Z` holt den alten Stand zurück. Neue Orte entstehen nicht von selbst.

### Speichern

Die App sichert laufend im Browser. „Speichern“ (`Strg + S`) legt eine Datei `*.dampfross.json` im Download-Ordner ab. Zum Weitergeben und als Sicherung die Datei nehmen: Die Browser-Sicherung verschwindet, wenn die Browserdaten gelöscht werden. „Datei“ > „Datei öffnen“ (`Strg + O`) lädt die Datei wieder, ebenso das Ziehen ins Fenster.

Ein neuer Plan, eine Datei oder ein Beispiel ersetzt den Plan im Editor ohne Rückfrage. Der bisherige geht nicht verloren: „Datei“ > „Frühere Pläne“ zeigt die letzten zehn. Den Editor am besten nur in einem Fenster öffnen, gesichert wird immer nur der letzte Stand.

### Drucken

„Drucken“ (`Strg + P`) öffnet den Dialog. Links wählst du, für wen die Datei ist, rechts siehst du die fertigen Seiten.

**Selbst drucken** (A3, A4 auf mehreren Blättern, auch verkleinert):

1. Papier wählen. „Mit Beiblatt“ hängt Ortsliste, Baukosten und Legende auf A4 an: eine Seite bis 36 Nummern, darüber mehrere. Der Dialog nennt die Zahl.
2. „PDF speichern“ und die Datei öffnen.
3. Im Druckfenster **„Tatsächliche Größe“** oder 100 % einstellen, nicht „An Seite anpassen“.
4. Kontrollstrecke nachmessen: Sie muss 100 mm lang sein, ein Feld misst dann 12 mm (verkleinert etwas weniger).

A4-Blätter an den Schnittmarken beschneiden und auf die markierte Klebekante kleben; die Reihenfolge steht unten auf jedem Blatt. Kommt das Beiblatt mit A3 in dieselbe Datei, braucht der Drucker beide Formate. Sonst die Seiten einzeln drucken.

**Für die Druckerei** (ein Bogen A3, A2 oder A1, das kleinste, auf das der Plan passt):

1. „A3, ein Bogen“ bzw. A2 oder A1 wählen. Für Pläne, die größer als A3 sind, ist das schon gewählt. Pläne größer als A1 passen auf keinen Bogen.
2. „Beschnitt je Seite“ aus dem Datenblatt der Druckerei eintragen (Vorgabe 3 mm, 0 bis 20 mm). Darunter steht, wie groß die Datei wird. Die gestrichelte Linie in der Vorschau ist die Schnittkante.
3. „PDF speichern“. Mit „Mit Beiblatt“ kommt der Knopf „Beiblatt speichern“ dazu, denn das Beiblatt ist eine eigene Datei auf A4.

Die Datei hat die Farben in CMYK, eingebettete Schriften, `TrimBox` und `BleedBox` und keine Schnittmarken. Sie ist kein PDF/X. Vor dem Bestellen das Datenblatt der Druckerei vergleichen: Bei A3 bleiben zwischen Schnittkante und Karte 10 mm, manche verlangen 15 mm. Quellenangaben und die Erläuterungen der Legende sind kleiner als die 6 pt, die manche als Mindestgröße nennen.

## Weiteres

Baukosten stehen in `src/core/rules.ts` und folgen den englischen Railway-Rivals-Regeln. Weicht das eigene Regelheft ab, dort ändern. Aufbau und Befehle für die Entwicklung: [`CLAUDE.md`](CLAUDE.md).
