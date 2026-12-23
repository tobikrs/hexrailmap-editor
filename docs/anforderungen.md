# Anforderungen Map-Editor

Festgehalten aus der ursprünglichen Ideenbeschreibung (Dezember 2026), ergänzt um die seither entschiedenen Punkte. Das ist kein Umsetzungsplan.

## Editor (erster Schritt)

- Hexagonales Raster, dessen Felder (Tiles) bearbeitet werden können.
- Felder bekommen die verschiedenen Flächentypen (Gelände): Flachland, Hügel, Meer, See.
- Flüsse lassen sich auf den **Kanten** zwischen Feldern einziehen.
- Felder mit der Spitze nach oben, Kartenstil geradlinig wie der Original-Spielplan.
- Spielpläne im Quer- und im Hochformat, beide füllen ein A3-Blatt (geplant, siehe [`plan-hochformat.md`](plan-hochformat.md)).
- Orte tragen die Würfelnummern 11–66, große Städte zwei oder drei davon; dazu Sonderziele S1–S6 und Fähren.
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

- Druck auf DIN A3.
- Alternativ Druck auf mehrere DIN-A4-Seiten, die man zusammenklebt.
- Felder messen gedruckt 12 mm von Kante zu Kante.
- Auf Wunsch ein Beiblatt mit Ortsliste nach Würfelnummern, Legende und Baukosten.

## Grenzen

Ergänzt am 23.12.2026; vorher war Ausland ein Gelände.

- Die Auslandsgrenze ist eine Linie, die auf den Kanten gezogen und dargestellt wird wie ein Fluss (vom Nutzer gewünscht: Das Gelände „Ausland“ sah in der Auswahl aus wie eine Stadt).
- Ob eine Linie Bedingungen erfüllen muss, um als Grenze zu gelten, hat der Nutzer offen gelassen. Umgesetzt ist die Fassung ohne Bedingungen.
