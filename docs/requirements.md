# Anforderungen Map-Editor

Festgehalten aus der ursprünglichen Ideenbeschreibung (Dezember 2026), ergänzt um die seither entschiedenen Punkte. Das ist kein Umsetzungsplan.

## Editor (erster Schritt)

- Hexagonales Raster, dessen Felder (Tiles) bearbeitet werden können.
- Felder bekommen die verschiedenen Flächentypen (Gelände): Flachland, Hügel, Meer, See.
- Flüsse lassen sich auf den **Kanten** zwischen Feldern einziehen.
- Felder mit der Spitze nach oben, Kartenstil geradlinig wie der Original-Spielplan.
- Spielpläne im Quer- und im Hochformat für A3, A2 und A1, dazu eigene Größen. Ein Feld ist immer 12 mm breit.
- Orte tragen Würfelnummern, große Städte zwei oder drei davon; dazu Sonderziele S1–S6 und Fähren.
- Die Würfel gehören zum Plan: Vorgabe sind zwei W6 (11–66), möglich sind zwei oder drei aus W4, W6, W8 und W10. Jeder Würfel liefert eine Stelle, nie zählt die Summe. Ein Bedienfeld im Kartenmodus und im Editor stellt sie ein und zeigt vorher, was daraus folgt; Format und Würfel ändern einander nie von selbst.
- Weitere Städte lassen sich als rote Punkte mit Namen zeigen. Sie spielen nicht mit; beim Generieren sind sie abwählbar.
- Die angeschnittenen Felder am Kartenrand zeigen blasses Gelände bis zum Rahmen und gehören nicht zum Spiel.
- Ein Spielbarkeits-Check nennt Hindernisse fürs Spielen und springt zur Stelle.

## Generator aus echter Geografie

- Man kann einen Ort auf der Erde eingeben.
- Eine echte Kartendarstellung liegt im Hintergrund.
- Daraus wird automatisch ein Spielplan erzeugt, der Berge, Flüsse, Wasser, Land und die Umrisse in das Hex-Raster und die Spielelemente übersetzt.
- Das Ergebnis soll wie eine Karte wirken, die in Raster und Elemente des Spiels passt.
- Der erzeugte Plan soll idealerweise nachbearbeitet werden können. Er muss nicht fertig sein, soll aber viel Grundstruktur liefern.
- Länder außerhalb des Spielgebiets lassen sich beim Generieren als Ausland abgrenzen; im Plan steht dafür eine Grenze.

## Zoom

- Rein- und rauszoomen.
- Auch ein detaillierter Ausschnitt, etwa eine einzelne Stadt, soll auf dieser Ebene ein interessantes Spielfeld ergeben.

## Export und Druck

Ganz wesentlich: Das Editierte muss sich exportieren und gut ausdrucken lassen.

- Druck auf DIN A3, größere Pläne als ein Bogen A2 oder A1.
- Alternativ Druck auf mehrere DIN-A4-Seiten, die man zusammenklebt.
- Felder messen gedruckt 12 mm von Kante zu Kante.
- Auf Wunsch ein Beiblatt mit Ortsliste nach Würfelnummern, Legende und Baukosten.

## Grenzen

Ergänzt am 23.12.2026; vorher war Ausland ein Gelände.

- Die Auslandsgrenze ist eine Linie, die auf den Kanten gezogen und dargestellt wird wie ein Fluss. Als Gelände sah Ausland in der Auswahl aus wie eine Stadt.
- Eine Linie muss keine Bedingungen erfüllen, um als Grenze zu gelten.
