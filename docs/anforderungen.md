# Anforderungen Map-Editor

Festgehalten aus der ursprünglichen Ideenbeschreibung (Dezember 2026). Das ist kein Umsetzungsplan.

## Editor (erster Schritt)

- Hexagonales Raster, dessen Felder (Tiles) bearbeitet werden können.
- Felder bekommen die verschiedenen Flächentypen (Gelände).
- Flüsse lassen sich auf den **Kanten** zwischen Feldern einziehen.

## Generator aus echter Geografie

- Man kann einen Ort auf der Erde eingeben.
- Eine echte Kartendarstellung liegt im Hintergrund.
- Daraus wird automatisch ein Spielplan erzeugt, der Berge, Flüsse, Wasser, Land und die Umrisse in das Hex-Raster und die Spielelemente übersetzt.
- Das Ergebnis soll wie eine Karte wirken, die in Raster und Elemente des Spiels passt.
- Der erzeugte Plan soll idealerweise nachbearbeitet werden können. Er muss nicht fertig sein, soll aber viel Grundstruktur liefern.

## Zoom

- Rein- und rauszoomen.
- Auch ein detaillierter Ausschnitt, etwa eine einzelne Stadt, soll auf dieser Ebene ein interessantes Spielfeld ergeben.

## Export und Druck

Ganz wesentlich: Das Editierte muss sich exportieren und gut ausdrucken lassen.

- Druck auf DIN A3.
- Alternativ Druck auf mehrere DIN-A4-Seiten, die man zusammenklebt.
