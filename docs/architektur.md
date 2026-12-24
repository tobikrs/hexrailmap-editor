# Architektur

Schnittstellen, Regeln und bekannte Schwächen des Map-Editors. Warum etwas so ist, steht in [`entscheidungen.md`](entscheidungen.md), was das Tool können soll, in [`anforderungen.md`](anforderungen.md).

## Grundsätze

- **Ein Zeichenweg für Bildschirm und Papier.** `render/scene.ts` erzeugt aus dem Plan Formen in Millimetern, `svg.ts` und `pdf.ts` geben sie nur aus. Der Druck sieht deshalb aus wie der Editor.
- **Der Plan ist unveränderlich.** Jede Änderung ist ein Befehl und ein Schritt zum Rückgängigmachen.
- **`core`, `render` und `geo` kennen weder Svelte noch Browser** und laufen in Node. Netzabrufe kommen über `Services` von außen.
- **Kein Zufall im Generator:** gleiche Daten und Einstellungen ergeben denselben Plan.

## Raster (`core/hex.ts`)

- Felder stehen mit der Spitze nach oben, ungerade Reihen sind um ein halbes Feld nach rechts versetzt.
- Jedes Feld, jede Ecke und jede Kante hat genau einen Schlüssel: Feld `"spalte,zeile"` ab 0, Ecke `"x,y"` auf einem ganzzahligen Gitter, Kante `"ecke|ecke"`.
- `fieldCenter`, `vertexPoint` und `edgeMidpoint` geben Millimeter ab der linken oberen Planecke, `fieldAt`, `vertexAt` und `edgeAt` rechnen zurück.
- `edgeNet` liefert das Netz der Kanten, `netPath` den besten Weg darauf, `shortestPath` ist die allgemeine Suche.

## Plan (`core/plan.ts`)

- **Gelände** liegt zeilenweise in `terrain`, Index `row * cols + col`.
- **Flüsse** (`rivers`) liegen nur zwischen zwei Landfeldern des Plans, nie am Wasser und nie am äußeren Rand. Eine Mündung endet an einer Ecke, die ein Wasserfeld berührt.
- **Grenzen** (`borders`) sind ebenfalls eine Kantenmenge, auch am Kartenrand. `landAreas` in `ferries.ts` lässt das Streckennetz nicht über sie.
- **Häfen** gibt es genau an Fährenden ohne Ort; sie entstehen und verschwinden automatisch.
- **Fähren** mit leerem `path` sind unterbrochen (`brokenFerries`). Sie heilen von selbst, sobald wieder ein Weg über Wasser besteht.
- **Ortsarten:** `town`, `special` und `dot`. Stadtpunkte (`dot`) spielen nicht mit; wer über `plan.places` rechnet, filtert mit `inGame`.
- **Kartenrand** (`rim.ts`): Die angeschnittenen Felder gehören nicht zum Spiel. `terrainAt` bleibt außerhalb des Plans `undefined`, deshalb sehen Regeln, Prüfung und Fähren den Rand nicht. `surfaceAt` liefert sein Gelände, `Plan.rim` enthält nur Abweichungen vom automatischen Zustand.
- **Bezug zur Erde:** `geo` (Mittelpunkt, Meter je Feld) und `sources` (Quellenangaben) stehen in jedem erzeugten Plan.
- **Einstellungen** (`settings`, optional): Hügel, Flüsse, Ortsnummern, rote Punkte, Heimatland (`Country.id`, `null` ohne) und Art der Sonderziele, mit denen der Plan erzeugt wurde. Von Hand gezeichnete und ältere Pläne haben keine; die Würfel gehören nicht hinein.
- **Würfel** (`dice`, optional): nur gesetzt, wenn nicht mit zwei W6 gespielt wird; lesen immer über `diceOf(plan)`.

### Würfel (`core/dice.ts`)

`Dice` sind die Seitenzahlen in Lesereihenfolge: zwei oder drei aus 4, 6, 8, 10, kleinster zuerst. Bei drei Würfeln zählt der erste nur halb: untere Hälfte 1, obere 2. W4 mit zwei W6 und drei W6 ergeben deshalb dieselben Nummern, bleiben im Plan aber unterscheidbar. `diceFromSides` bringt die Würfel in diese Reihenfolge.

- Jeder Würfel liefert eine Stelle, W10 zählt die 10 als 0. **Die Nummer 0 gibt es** (zwei W10, „00“), Nummern also nie auf wahr oder falsch prüfen.
- `townNumbers(dice)` nennt alle Ortsnummern (16 bis 200), `regionNumbers(dice)` dieselben je Gegend.
- `numberLabel(dice, art, nummer)` und `placeLabel(dice, ort)` sind die einzige Schreibweise, für Karte, Beiblatt, Oberfläche, Prüfung und Suche.
- Sonderziele bleiben S1–S6 und hängen nicht an den Würfeln.

### Nummern

- `Place.numbers` ist aufsteigend, leer heißt ohne Nummer. Orte tragen höchstens drei Würfelnummern, Sonderziele eine von S1–S6 (`maxNumbers`, `numbersFor(plan, art)`).
- `numberOwners(plan, art)` ordnet jeder Nummer ihren Ort zu. Doppelte verdeckt es; wer sie prüfen will, zählt über `Place.numbers`.
- `addNumber` nimmt eine vergebene Nummer dem anderen Ort weg, `changeNumber` und `removeNumber` ändern und entfernen. `updatePlace` ändert nur Name und Art.
- `numberPlaces(places, wanted?, dice?)` nummeriert nach Gegenden, `wanted` nennt die Anzahl je Ort, ohne `dice` gelten zwei W6. Ein Ort wird nie geteilt; passt eine Mischung nicht in Gegenden zu 4, 8 oder 10, bekommt ein Ort eine Nummer weniger. Sind mehr Nummern gewünscht, als es gibt, geben zuerst Städte ihre zusätzlichen ab.
- **Würfel ändern:** `diceChange(plan, dice)` sagt vorher, was geschieht (`suggested`, `canKeep`, `losing`, `unnumbered`), `changeDice(dice, 'keep' | 'renumber')` tut es in einem Schritt. Ändert sich die Stellenzahl, geht nur `renumber`. `settings.numbers` folgt (`wishFor`): Wer die Obergrenze wollte, will die neue, sonst bleibt die Zahl, soweit sie passt.
- **Für die Oberfläche:** `diceName`, `numberRange`, `readingNote` (dieselbe Lesehilfe wie auf dem Beiblatt), `exampleRoll` (fester Beispielwurf je Würfelsatz) und `diceFit` (ab 15 Feldern je Nummer passt es, ab 10 wird es eng).

### Befehle und Verlauf

- `editor.run(command)` führt einen Befehl aus. Einen ganzen Plan setzt `editor.replace(plan, text)`, ein einziger Rückgängig-Schritt; dabei werden Flüsse am Wasser entfernt, Fähren geführt und Häfen angelegt.

### Prüfung (`core/check.ts`)

`checkPlan(plan)` liefert Befunde `{ severity, text, target? }`, Fehler zuerst. `editor.jumpTo(target)` wählt die Stelle aus und rückt sie ins Bild.

- **Fehler:** keine einzige oder doppelte Nummern, Ort im Wasser, unerreichbarer Ort, Fähre ohne Wasserverbindung.
- **Warnungen:** freie Nummern, Ort ohne Nummer oder Namen, fehlende Sonderziele, Orte direkt nebeneinander, doppelte Fähre.

### Formate (`core/formats.ts`)

`FORMATS` nennt je Format Papier, Ausrichtung, Spalten, Zeilen und Rand; das erste ist die Vorgabe. `formatOf(cols, rows)` ordnet eine Größe zu, `null` heißt „Eigene“. `turnedFor` liefert das gedrehte Format, wenn ein gesuchtes Gebiet nicht zum Rahmen passt. Die Plandatei speichert kein Format.

## Plandatei (`core/file.ts`)

JSON mit Versionsnummer, Endung `.dampfross.json`. Gespeichert wird Format 4, mit anderen Würfeln als zwei W6 Format 5 mit `dice`; ältere Programmstände melden dann „neuere Version“. `settings` kam ohne neue Nummer hinzu: Das Feld darf fehlen, ungültige Werte lehnt `parsePlan` ab.

| Format | Änderung | Beim Öffnen |
| --- | --- | --- |
| 5 | `"dice":[6,8]`, nur bei anderen Würfeln | aktuell |
| 4 | `borders` statt Gelände „Ausland“ | aktuell |
| 3 | `"numbers":[25,26]` statt `"number":25` | wird umgewandelt (`abroad.ts`) |
| 2 | eine Nummer je Ort | wird umgewandelt |
| 1 | anders ausgerichtete Felder | wird abgelehnt |

Dieselbe Umwandlung gilt für die Sicherung im Browser und „Frühere Pläne“.

## Zeichnen und Druck (`src/render/`)

- **`scene.ts`**: `buildScene(plan, options)`. Der rote Ortsrand liegt unter Umrissen, Flüssen und Grenzen, die Nummern darüber. Zweistellige stehen nebeneinander („25/26“), dreistellige untereinander, drei aufeinanderfolgende als „222–“ über „224“. `borderPen` liefert Breite und Farbe der Grenze je Maßstab, auch für die Legende.
- **`labels.ts`**: Maße der Ortszeichen (`RING`, `DOT_RADIUS`) und Lage der Namen.
- **`sheet.ts`**: `buildCanvas` ergibt Karte und Streifen mit Titel, Quellen, Legende und Kontrollstrecke, `buildImage` dasselbe mit weißem Rand, `buildSupplements` das Beiblatt: bis 36 Nummern eine Seite, darüber Seiten mit der Ortsliste in drei Spalten (bis 120 je Seite) und eine letzte mit dem Rest. Mit anderen Würfeln steht oben, welcher vorn zählt.
- **`tiling.ts`**: `layoutPages` berechnet Blattzahl und Maßstab, `buildPages` die fertigen Seiten. Papiere sind A4 bis A1; `paperMargin` gibt 10 mm, bei A2 und A1 15 mm. `shopPaper` nennt das kleinste Papier, auf das der Plan als ein Bogen passt (ab A3), `singleSheetBeyondA3` dasselbe nur für Pläne, die auf A3 nicht passen; dort ist die Druckerei im Dialog vorgewählt.
- **Druckerei:** `buildShopSheet` gibt eine Seite, `buildShopSupplements` eine oder mehrere, jede in Endformat plus Beschnitt (`Sheet.bleed`), ohne Schnitt- und Klebemarken, die Karte mit Koordinaten in 2,12 mm statt 1,7 mm (`SHOP_COORDINATE_MM`). `renderPdf` setzt dafür `TrimBox` und `BleedBox`.
- **`cmyk.ts`**: die einzige Zuordnung von Bildschirmfarbe zu CMYK. `cmykColors(plan, { inkSaving })` geht als `cmyk` an `renderPdf`; eine Farbe ohne Eintrag ist ein Fehler. **Wer in `style.ts` oder in einer Zeichenfunktion eine Farbe ergänzt oder ändert, trägt sie hier ein.** Die zwei Grenzfarben mischt `cmyk.ts` mit demselben Anteil (`borderShare`) wie der Bildschirm. Ohne die Option bleibt das PDF in RGB.
- **Streifen:** ab 330 mm Breite Titel, Legende und Kontrollstrecke nebeneinander, ab 230 mm Titel neben der Kontrollstrecke und die Legende darunter, sonst alles untereinander.
- **`turned`** an einer Textform dreht sie um 90°; genutzt für die Klebekante zwischen Blättern untereinander.
- **`block.ts`**: `blockShapes` und `riverShape` zeichnen für den Kartenmodus einen Block mit den Maßen aus `scene.ts`.
- **`pdf.ts`**: `renderPdf` läuft auch in Node. `ui/export.ts` lädt Schriften und PDF-Bibliothek erst beim Export.
- **Maße:** Feld 12,0 mm, verkleinert auf zwei A4-Blätter 11,3 mm. Die Kontrollstrecke misst immer 100 mm. `tests/unit/print.test.ts` misst nach.

## Kartendaten (`src/geo/`)

- **`load.ts`** lädt, was der Generator braucht. Die Adresse der Vektorkacheln enthält einen Datumsstand, deshalb immer über das TileJSON holen.
- **`mercator.ts`** rechnet zwischen Welt und Planmillimetern. `nominalKm` rechnet die Feldbreite auf 50° Breite um; Regeln je Maßstab richten sich danach und ändern sich beim Verschieben nicht.
- **`overview.ts`** macht aus den Bögen der Länderflächen (`countries-110m`) einen SVG-Pfad, an der Datumsgrenze getrennt, und rechnet Fenster und Rahmen der Übersichtskarte.
- **`large-rivers.json`** ist die Flussliste nach Rang aus Natural Earth, gepackt 210 KB. Sie wird erst ab 9 km je Feld geladen und entsteht mit `node scripts/flussliste.ts <Ordner>`.
- **`names.ts`** wählt deutsche oder lateinische Namen, **`sources.ts`** die Quellenangaben, **`search.ts`** fragt Photon.

| Zweck | Quelle |
| --- | --- |
| Gewässer, Flüsse, Orte, Fährlinien, Hintergrundkarte | OpenFreeMap (OpenStreetMap) |
| Höhen | Terrain Tiles auf AWS (Terrarium-PNG) |
| Ortssuche | Photon, nur beim Absenden der Suche |
| Länderflächen | `world-atlas` (Natural Earth), fest eingebaut |
| Große Flüsse | Natural Earth, fest eingebaut |

## Generator (`src/geo/generate/`)

`generatePlan(data, options, given)` liefert `{ plan, stats, notes }`. `stats` und die fertigen Hinweise in `notes` werden nicht gespeichert.

`options.dice` sind die Würfel des Plans, `options.numbers` höchstens so viele, wie sie hergeben. Bis zu N/9 Städte bekommen zwei Nummern.

**Reihenfolge:** Wasser, Hügel, Flüsse, Grenzen und Rand, Fähren, Orte mit Sonderzielen und Nummern. Fähren kommen vor den Orten, weil Inseln ohne Verbindung keine Orte bekommen.

- **`given`** übernimmt feststehende Teile unverändert: `coast`, `hills`, `rivers`. `riversInland` macht breite Flüsse immer zu Binnenwasser. So gleicht der fertige Plan der Vorschau.
- **Hügel** (`hills.ts`): `HillMap` rechnet auf einem beliebig großen Raster, `hillsOnBoard` wendet sie auf den Plan an.
- **Flüsse** (`rivers.ts`, `corners.ts`): ab 9 km je Feld aus der Liste nach Rang, darunter aus den Kacheln.
- **Ausland:** Der Generator rechnet intern mit Auslandsfeldern (`Ground`), `withAbroadAsBorders` macht daraus Grenzen. Zu welchem Land ein Feld gehört, steht in `Country.fields`; `countriesIn(lands, frame)` füllt das nach derselben Regel wie die Vorschau, siehe „Land je Feld“ unter [Live-Rechnung](#live-rechnung-srcgeolive).
- **Sonderziele ohne Heimatland** (`chooseSpecials`) sind Orte außerhalb des Plans, höchstens eine längere Planseite weit.
- **Sonderziele mit Heimatland** (`countries.ts`, `places.ts`): `borderFields` sammelt die Grenzfelder je Nachbarland, `mainCities` die wichtigste Stadt, `neighbourSpecials` wählt aus.

## Live-Rechnung (`src/geo/live/`)

Rechnet für den Kartenmodus Gelände, Flüsse und mit Heimatland die Grenze in Blöcken von 8 × 8 Feldern. Spalten und Zeilen sind überall Eingabe.

| Modul | Aufgabe |
| --- | --- |
| `grid.ts` | Zoomstufen (`latticeAt`, `stepFor`), Gitter eines vorhandenen Plans (`latticeOfPlan`), Blöcke, Ausschnitt zum Rahmen (`cornerFor`, `middleOf`, `frameAt`) |
| `lands.ts`, `coast.ts`, `river-net.ts` | Landmassen, Küstenregel, Flüsse nah dran |
| `countries.ts` | `CountryMap`: Land je Feld, für Vorschau und fertigen Plan dieselbe Regel |
| `river-choice.ts` | `RiverChoice`: welche Flüsse unter 9 km je Feld bei weniger als 100 % bleiben |
| `list-rivers.ts`, `map-tile.ts`, `measure.ts` | Flüsse der Liste je Block, Kachel lesen, Wasseranteil und Höhen je Feld |
| `live-map.ts` | `LiveMap`: ein Block mit Gelände, Hügeln, Flüssen und Landmassen, mit Heimatland auch Ausland und Grenze |
| `tile-store.ts` | Kachelspeicher: höchstens 6 Abrufe zugleich, verwirft Wartendes bei neuem Ausschnitt. Scheitert ein Abruf, der noch zum vorigen Ausschnitt gehört, zählt das nicht als Ausfall, sondern wird neu versucht |
| `preview.ts`, `worker.ts` | Steuerung von der Mitte nach außen, Nachrichten des Workers; Einstieg ist `src/ui/live-worker.ts` |
| `plan.ts` | `planBlocks`, `planPart`, `loadPlanData`, `finishPlan`: von der Vorschau zum fertigen Plan |
| `plan-worker.ts` | Rechnet den fertigen Plan in einem zweiten Worker; Einstieg ist `src/ui/plan-worker.ts` |
| `files.ts` | Der zweite Worker holt seine Dateien über den Kachelspeicher des ersten (`MessageChannel`) |

**Ablauf:** `Preview.show({ lattice, from, to, home, hillDensity, riverDensity, version })` liefert Blöcke, `planPart` schneidet daraus den Plan, `loadPlanData` und `finishPlan` machen ihn fertig.

**Beim Verschieben springt nichts.** Das Raster ist an der Welt verankert, ein Block hängt nur von Zoomstufe und Ort ab, nie vom Ausschnitt. Braucht eine Regel etwas von weiter weg, bleibt der Block offen, bis die Kachel da ist. Er erscheint später, aber nie falsch.

**Küste ab 9 km je Feld: Land geht vor Meer.** Was über Land verbunden ist, bleibt verbunden. Jedes Land ab einem Viertel Feld bekommt ein Feld, Inseln ab 0,6 Feldern. Stoßen getrennte Landmassen aneinander, wird das schwächere Feld Meer. Alle Schwellen stehen oben in `coast.ts`.

**Land je Feld** (`CountryMap`): Es zählt das Land mit dem größten Anteil am Feld, gemessen an rund 320 Punkten, die in jedem Feld gleich liegen. Wo die Länderflächen nur Meer kennen, an Küsten und auf kleinen Inseln, zählt das nächste Land der Welt. Beides hängt nur vom Ort ab, nicht vom Block oder vom Ausschnitt. Ob das Feld überhaupt Land ist, entscheiden weiter Küste und Kacheln.

- `measured(field)`: gemessenes Land oder `null` im Meer.
- `at(field)`: das Land, zu dem das Feld gehört, sobald es Land ist.

**Heimatland:** `home` ist überall eine Liste von `Country.id`, `null` heißt: kein Ausland, keine Grenze. `LiveMap` merkt sich Blöcke ohne Heimatland und leitet Ausland, Grenze und Hügel daraus ab, ein Wechsel kostet deshalb nur 1 bis 3 ms je Block.

| In `Block` | Inhalt |
| --- | --- |
| `borders` | Grenze zwischen Heimat und Ausland, dieselben Kanten wie im fertigen Plan; nie am Wasser, leer ohne Heimatland |
| `abroad` | je Feld, ob es Land im Ausland ist; `null` ohne Heimatland |
| `terrain` | im Ausland `land` statt `hill` |
| `hills` | Hügel ohne Rücksicht auf Ausland, für den fertigen Plan |

**Einstellungen ändern und Länder abfragen:**

| Stelle | Schnittstelle |
| --- | --- |
| Oberfläche | `session.change({ hillDensity: 0.5 })` nimmt jede Auswahl aus `GenerateOptions`, `session.options` liest sie. `session.home = ['756']` oder `null` ist die Kurzform für das Heimatland. `current` passt erst wieder, wenn der neue Plan da ist |
| Länder | `await session.countries()` nennt `{ id, name }` der Länder unter dem Rahmen, deutsch sortiert, `null` bei einem Fehler. Der Worker beantwortet dafür `countries` mit `id` und `area` |
| Vorschau-Worker | `home`, `hillDensity`, `riverDensity` und `version` in `show`; ohne Angabe gelten 100 % |
| Plan-Worker | `options` im Auftrag `plan`, vollständige `GenerateOptions` |

- **Vorschau:** Nur `home`, `hillDensity` und `riverDensity` verwerfen die Blöcke. Ortsnummern, rote Punkte und Sonderziele ändern allein den fertigen Plan.
- **`version`:** Die Seite zählt hoch, sobald sie Blöcke verwirft. Der Worker schickt dann alle neu, auch die anderer Zoomstufen, und die Seite übergeht Nachrichten mit alter Nummer. Wer Blöcke verwirft, ohne hochzuzählen, wartet vergeblich auf neue.
- **Rasches Ziehen staut sich nicht:** `change` rechnet nicht selbst. Bestellt wird mit dem Stand beim nächsten Bildschirmbild, Überholtes verfällt. Im Test führten 60 Änderungen zu einem einzigen Plan.

**Flüsse unter 9 km je Feld:** In Städten wechselt ein Fluss oft den Namen. `river-net.ts` verbindet die Stücke, schließt kurze Lücken und führt Hauptflüsse durch Wasserflächen weiter, damit Städte erkennbar bleiben.

**Regler für Hügel und Flüsse** (0 bis 200 %, im Code 0 bis 2). Vorschau und fertiger Plan rechnen gleich, denn der Plan übernimmt die Blöcke. Bei 100 % bleibt alles, wie es ohne Regler war.

| Was | Regel |
| --- | --- |
| Hügel | `HillMap` mit `hillDensity`, wie in `generatePlan`; bei 0 % keine Höhenkacheln |
| Flüsse ab 9 km je Feld | `shiftedRank` in `rivers.ts` verschiebt den Rang, gemeinsam mit `layRivers`. Anders als in `generatePlan` kommen keine Flüsse aus den Kacheln dazu |
| Flüsse darunter, unter 100 % | `RiverChoice`: vom Netz bei 100 % bleiben ganze Flüsse ab einer Mindestlänge, bei 50 % rund 24 Felder, dazu jeder Fluss, in den ein bleibender mündet. Kürzere bleiben als Verbindung von höchstens 48 Feldern zwischen zwei verschiedenen Stellen an bleibenden Flüssen oder Seen; Ringe und das Meer zählen nicht |
| Flüsse darunter, über 100 % | Auch kürzere benannte Flüsse zählen, bei 200 % ab gut 2 statt 9 Feldern. Das Netz bei 100 % ist die Vorgabe (`given`) und verliert keine Kante |

`LiveMap.setDensity` vergisst nur, was von der geänderten Dichte abhängt.

**Hinweise für die Nutzung:**

- Die Grenze eines Blocks zeichnet `borderShape` (`render/block.ts`) mit Strich und Farbe aus `borderPen`; liegt sie an einem Fluss, rückt sie auf die Seite, die `Block.abroad` nennt.
- Zur Wahl stehen Länder mit mindestens einem Feld. Ein Heimatland außerhalb des Rahmens ist erlaubt: Dann ist alles Ausland, und der Plan bekommt keine Orte.
- `loadPlanData` lädt keine Höhen. In `planSources` trotzdem `elevation: true` angeben, denn die Hügel stammen daraus.
- Die Nachricht `state` nennt in `error` den Grund eines Fehlers, in `missing` die offenen Blöcke.
- Die Nachricht `block` nennt in `ms` die Rechenzeit, `null` bei einem Block aus dem Speicher.

## Kartenmodus (`src/ui/`)

Vollbild über dem Editor: Der blaue Rahmen steht fest, die Karte wandert darunter. Er ist der Weg zu Plänen aus echter Landschaft: `Shell.openMap({ place?, search? })` führt aus Startansicht, Leiste, Menü, Tasten (K und G) und Befehlssuche hinein.

Größe und Einstellungen kommen aus dem offenen Plan, sonst 32 × 24 und `DEFAULT_OPTIONS`. Die Würfel behält nur „Ausschnitt ändern“, ein neuer Plan hat zwei W6; der Regler „Ortsnummern“ reicht bis zu ihrer Obergrenze. Geändert werden sie über das Würfel-Panel und wirken wie jede andere Einstellung. Über dem Regler steht die vergebene Zahl nur, wenn der fertige Plan zu Rahmen und Spalte passt (`Settled.options`), sonst das Ziel („höchstens 50“). Ein Plan mit Ort heißt „Ausschnitt ändern“, sonst „Aus echter Landschaft“. Ein älterer Plan mit Grenzen ohne `settings` bekommt das Land unter der Mitte als Heimatland. Ist nichts geändert, ersetzt „Übernehmen“ nichts.

| Modul | Aufgabe |
| --- | --- |
| `MapMode.svelte` | Oberfläche, Gesten, Tastatur, Suche, Übernehmen, Quellenangaben, Messwerte |
| `MapSettings.svelte` | Spalte links: Größe, Regler, Würfel, Ortsnummern, Heimatland, Sonderziele, Hinweise |
| `DiceDialog.svelte` | Würfel-Panel für Kartenmodus und Editor; „Nummern im Plan“ nur, wenn ein Plan übergeben ist und Nummern trägt |
| `DiceRow.svelte`, `DiceFaces.svelte` | Zeile „Würfel“ mit „Ändern“ in Spalte und Ortsliste |
| `SizeChoice.svelte` | Format oder eigene Spalten und Zeilen mit Satz zu Feldzahl und Blättern (`sheetCount`), auch für „Neuer Plan“ |
| `Overview.svelte` | Übersichtskarte unter der Spalte, unter 15 km je Feld; Geometrie in `geo/overview.ts` |
| `map-camera.ts` | `MapCamera`: Schieben, Schwung, Zoom in Stufen, Einrücken auf ganze Felder, Umrechnung zwischen Bildschirm, Gitter und Plan. Ohne Browser, die Zeit kommt von außen |
| `wheel.ts` | Mausrad, Wischen und Spreizen unterscheiden, auch für die Zeichenfläche des Editors |
| `map-session.svelte.ts` | `MapSession` verbindet Kamera, beide Worker und Zeichenfläche und bestellt den Plan, wenn die Karte ruht |
| `map-layers.ts`, `paint.ts` | Blöcke samt Flüssen als Bilder zwischenspeichern und zeichnen |
| `plan-worker.ts` | Zeichnet den fertigen Plan ohne Ortsnummern, einmal mit und einmal ohne Kartenrand |
| `map-measure.ts` | Bildrate und Zeit je Block, Messlauf über Hamburg, Schweiz und Tirol |
| `hand-work.ts` | Erkennt, ob am Plan von Hand gearbeitet wurde |

**Formatvorschlag.** Nach einer Suche bietet die Spalte das gedrehte Format an, solange der Ort im Rahmen liegt. Annehmen setzt die Größe und fliegt den Treffer neu an.

**Einstellungen ändern.** Regler warten 0,15 s, dann verfallen die Blöcke (`BlockLayers.expire`): Das alte Bild bleibt stehen, bis das neue gerechnet ist. Eine neue Größe behält Mitte und Zoomstufe.

**Der Rahmen steht fest.** `fitFrame` rechnet mit der Höhe von Kopf- und Fußleiste, deshalb sind beide während einer Sitzung gleich hoch: Maßstab und Meldung haben zusammen zwei Zeilen, eine Fehlermeldung bekommt beide, und die Quellenangabe in der Leiste ist eine feste kurze Zeile.

**Zoomstufen.** Feste Stufen von 213 bis 0,15 km je Feld. Hat ein Plan einen eigenen Maßstab, ersetzt sein Gitter die nächste Stufe (`excerptOfFrame`). So öffnet er deckungsgleich, und Übernehmen ohne Bewegen ändert den Ausschnitt nicht.

**Gültiger Plan.** `MapSession.current` gibt den fertigen Plan nur zurück, wenn die Kamera ruht und er zu Ausschnitt und Einstellungen passt. Wer übernimmt, fragt `current` und nicht `status`, das der Bewegung um ein Bild nachläuft.

**Übernehmen** ist ein einziger Rückgängig-Schritt (`editor.replace`). `editor.markPristine` merkt sich eine Prüfsumme der Plandatei ohne Titel im `localStorage`; auch die Beispiele setzen sie. Weicht der Plan davon ab und ist er nicht leer, warnt der Kartenmodus vor dem Ersetzen.

**Beim Schieben nur fertige Bilder.** Je Bildschirmbild werden Bilder verrückt; viele Striche und Beschneiden entlang der Feldkanten passieren vorher und nur einmal. Blockbilder zeichnet der Browser ohne Grafikkarte (`willReadFrequently`), denn mit ihr meldet sich die Arbeit erst später und die Frist je Bild griffe nicht.

**Anzeige beim Rechnen.** Neue Blockbilder blenden ein, das deckt auch den Wechsel der Zoomstufe weich ab; der alte Plan geht dabei als Überblendung. Wo noch Blöcke fehlen, liegt ein blasses Feldraster unter einem wandernden Licht, und über die Felder im Rahmen läuft es bis zum fertigen Plan in Blau. Der Rahmen atmet nur leise. Mit „weniger Bewegung“ im System steht alles still. Verläufe füllen nur den Streifen, in dem das Licht gerade ist, sonst kosten sie Bildrate.

**Quellen.** Unten rechts steht nur die Angabe von OpenFreeMap, alles Weitere öffnet „Alle Quellen“. Die Liste steht auch geschlossen im Dokument.

**Messwerte:** Taste M im Kartenmodus. „Messlauf starten“ fährt in drei Gegenden dieselbe Strecke mit frischen Workern. Der Bericht nennt Bildrate, Zeit der Seite je Bild und Rechenzeit je Block. „Bis zum fertigen Plan“ zählt vom Loslassen oder von der letzten Änderung bis zum fertigen Plan.

## Oberfläche (`src/ui/`)

- **`editor.svelte.ts`** hält den Zustand, `App.svelte` Tastenkürzel und Dialoge (`dialog`), `layouts/Lotse.svelte` die Anordnung. Neuer Dialog: Muster `NewPlanDialog.svelte`.
- **Würfel-Panel:** im Editor ein Dialog von `App.svelte` (`Shell.openDice`), sodass dessen Tastenkürzel ruhen; im Kartenmodus liegt es neben dessen `<dialog>`, damit Tasten nicht die Karte bewegen. Knöpfe an ihrer Grenze tragen `aria-disabled` statt `disabled`, sonst ginge der Fokus verloren. Schließen nur über `Dialog.close()`, dann kehrt der Fokus zurück.
- **`tools.ts`** und **`preview.ts`**: neue Werkzeuge an beiden Stellen ergänzen. `previewPoint` und `previewField` sagen, was ein Klick träfe, `nextStep` liefert den Text für den nächsten Schritt.
- **`pointer.ts`**: Fluss und Grenze teilen sich Zeichnen, Vorschau und Radierer (`LINES`). `eraseTarget` entscheidet für Radierer und Vorschau gemeinsam.
- **`tokens.css`** enthält alle Farben, Schriftgrößen und Abstände, `app.css` die gemeinsamen Formen. Komponenten verwenden nur diese Werte.
- **`storage.ts`** sichert laufend im Browser. Verdrängte Pläne liegen unter „Frühere Pläne“, höchstens zehn. Beim Schließen der Seite schreibt die App in den `localStorage`, weil IndexedDB dann nicht mehr fertig wird.
- **Startansicht** nur ohne Sicherung. Eine unlesbare Sicherung führt zu einer Meldung.

## Tests und Skripte

Einzelner Test: `npm run test -- tests/unit/app.test.ts` bzw. `npm run test:e2e -- start`. Importe von TypeScript-Dateien tragen die Endung `.ts`.

- **Browsertests:** `startApp()` in `tests/e2e/helper.ts` startet Entwicklungsserver und Chromium, `errors` sammelt Konsolenfehler. `startMapApp()` in `kartenmodus-helfer.ts` beantwortet die Kartendienste aus gespeicherten Daten und kann einzelne ausfallen lassen. `tests/e2e/map.ts` rechnet Planmaße in Bildschirmpunkte um und liest den gespeicherten Plan. Screenshots landen in `tests/e2e/screenshots/`.
- **Auf GitHub** laufen bei jedem Pull Request und auf `main` dieselben Prüfungen wie `npm run verify` (`.github/workflows/verify.yml`), ohne die echten Kartendienste. `CHROMIUM_PATH` nennt dort den Browser, `E2E_WORKERS` die Zahl gleichzeitiger Browser und `E2E_SLOWDOWN` den Faktor für alle Zeitgrenzen; ohne Angabe gelten `/usr/bin/chromium`, 4 und 1. Jede eigene Zeitgrenze in einem Browsertest geht durch `patient(ms)` aus `helper.ts`, sonst wird sie auf GitHub zu knapp. Aktionen sind auf eine Commit-Kennung festgelegt. Wer eine aktualisiert, ändert Kennung und Kommentar.
- **WebGL ohne Grafikkarte** braucht die Schalter in `CHROMIUM_ARGS`.
- **`beispiel-format2` und `beispiel-format3`** in `tests/fixtures/` sind alte Plandateien. Nicht neu erzeugen, sie prüfen die Umwandlung.
- **Gespeicherte Kartendaten** in `tests/fixtures/` sind zusammen höchstens 10 MB groß.

| Befehl | Zweck |
| --- | --- |
| `node scripts/referenz.ts` | Referenzpläne neben der echten Karte in `referenz/`, dazu Kennzahlen; auch `breite,länge,meterJeFeld[,spalten,zeilen]`, `--zahlen`, `--neu` |
| `node scripts/vorschau.ts` | Live-Rechnung in sechs Gegenden: Zeit je Block, Abweichungen, Bild neben dem fertigen Plan; auch `breite,länge,kmJeFeld[,spalten,zeilen]`, `--zahlen`, `--heimat=Schweiz[,Italien]`, `--huegel=50` und `--fluesse=200` in Prozent |
| `node scripts/testkacheln.ts` | gespeicherte Kartendaten neu bauen, mit `--vorschau [gegend]` nur die der Live-Rechnung |
| `node scripts/beispielplan.ts` | gemeinsamen Testplan neu erzeugen |
| `node scripts/beispiele.ts` | Beispielpläne und PDFs neu erzeugen, nötig nach Änderungen am Kartenstil |

## Bekannte Schwächen

### Editor

- Ein bestehender Plan lässt sich nicht vergrößern oder beschneiden.
- Die Zeichenfläche des Editors lässt sich nicht mit der Tastatur bedienen, alles andere schon.
- Zwei Fenster teilen sich eine Sicherung, der zuletzt geänderte Plan gewinnt, mit Meldung.
- Auf sehr großen Plänen reagiert das Malen träge: je Mausbewegung rund 0,05 s beim Standardplan, 0,44 s bei 120 × 80 Feldern (Chromium ohne Grafikkarte).
- Wird eine Grenze im Spielfeld radiert, bleiben ihre blassen Stücke am Kartenrand stehen.
- Die Befunde der Prüfung sind nicht auf der Karte markiert.
- Nicht geprüft: Touchgeräte, Vorleseprogramme, andere Browser als Chromium. Zoomen mit zwei Fingern fehlt.

### Druck

- Ein Probedruck auf Papier steht aus, auch einer aus der Druckerei. Die CMYK-Werte sind nicht am Druck geprüft, die Vorschau im Dialog zeigt die Bildschirmfarben.
- Das Druckerei-PDF ist kein PDF/X: ohne Ausgabeprofil und Überdruckangaben.
- Im Druckerei-PDF sind Quellenzeilen (ab rund 5,7 pt, bei sehr langen weniger) und die Erläuterungen der Legende (5,95 pt) kleiner als 6 pt.
- Bei A3 liegt die Karte nur rund 12 mm von der Schnittkante (Rand 10 mm), manche Druckereien verlangen 15 mm.
- Bei 120 × 80 Feldern braucht der Druckdialog rund 10 s zum Öffnen (Chromium ohne Grafikkarte), weil die Vorschau alle Blätter zeichnet.
- Die Blattzahl unter der Größenauswahl rechnet mit der Legende eines leeren Plans. Bei eigenen Größen nahe einer Blattgrenze kann ein voller Plan ein Blatt mehr brauchen.
- Die Schrift kennt Latein, Griechisch und Kyrillisch. Anderes erscheint im PDF als Kästchen.
- Schnittkanten können durch Ortsnamen laufen.
- PNG-Dateien enthalten keine Angabe zur Druckgröße. Zum Drucken ist das PDF gedacht.

### Generator

- Die App hängt von kostenlosen Diensten ohne Zusage ab: OpenFreeMap, Höhenkacheln auf AWS, Photon.
- Höchstens 8 Fähren je Plan. In Inselgegenden bleiben kleine Inseln ohne Ort und Fähre.
- Schmale Seen bekommen absichtlich ein Feld, das sie nicht zur Hälfte füllen. In der Schweiz stimmen deshalb nur 50 % der Wasserfelder mit der echten Fläche überein.
- Die Bedeutung einer Stadt stammt aus dem Rang in den Kartendaten, nicht aus Einwohnerzahlen.
- Hauptstädte im Ausschnitt zählen mit, auch im nicht gemeinten Land. Wer nur ein Land meint, grenzt das Ausland ab.
- Ist nur ein kleines Land die Heimat, reicht der Platz nicht für 36 Nummern und sechs Sonderziele. Kartenmodus und Prüfung melden das.
- In umstrittenen Gebieten folgt die Zuordnung den Länderflächen von Natural Earth. Mit Israel als Heimat steht Jerusalem deshalb für die Palästinensischen Gebiete. Von Hand umbenennen oder „Nachbarländer selbst“ wählen.
- Einzelne Namen bleiben fremdsprachig, wenn OpenStreetMap keinen deutschen kennt.
- Gesuchte Orte, die auf der Datumsgrenze liegen (etwa Taveuni), nennt Photon mit der Breite der ganzen Welt. Der Kartenmodus zeigt sie viel zu weit, danach von Hand heranzoomen.
- Am Planrand kennt die Hügelregel nur das Gelände im Plan. Flüsse der Liste folgen der nächsten Feldecke und wirken etwas eckig.

### Live-Rechnung

- Unter 9 km je Feld glättet der fertige Plan die Küste nach dem Ausschnitt. Meist wechseln deshalb bis zu 2,6 % der Felder beim Anhalten, in Schärengebieten 3 bis 11 %, dazu einzelne Flusskanten am Wasser.
- Ein Block braucht im Median 2 bis 11 ms, am längsten im Hochgebirge, dort bei 200 % Flüssen rund 12 ms. Einzelne Küstenblöcke brauchen bis rund 100 ms.
- Unter 100 % Flüssen dauert ein Block nah dran länger, denn die Länge der Flüsse zählt über den Ausschnitt hinaus: Für 25 Blöcke entstehen bei Lyon und Warschau rund 55 Flussnetze. Nur für die Blöcke unter dem Plan sind es bei 50 % im Median 12 bis 13 ms (Lyon), 8 bis 10 ms (Warschau) und 17 bis 18 ms (Tirol) statt 6 bis 9 ms, einzelne bis rund 135 ms. Mit einem Block Rand ringsum verteilt sich das auf 5 bis 6 ms. Es bremst nur den Worker, nicht das Bild.
- An diesen Küstenfeldern weichen mit Heimatland auch einzelne Grenzkanten ab, in den Stichproben höchstens 6 je Plan. Ab 9 km je Feld stimmen alle überein.
- Mehr als 100 % Flüsse ändern wenig, wo die Daten nichts mehr hergeben: zwischen 9 und 16 km je Feld gar nichts, um Hamburg, Berlin und Lübeck kaum etwas.
- Weniger als 100 % lichten Kanalgegenden wie Berlin und Holland kaum aus, denn dort verbindet fast jedes Stück zwei andere. Wo es nur kurze Flüsse gibt, bleibt umgekehrt fast keiner, etwa um Kopenhagen.
- Ein Fluss zählt nur so weit als einer, wie seine Stücke in den Daten zusammenhängen. Die Weser unterhalb von Bremen gilt deshalb als eigener Fluss von rund 20 Feldern und fehlt bei 50 % auf dem Plan der Nordseeküste.
- Unter 100 % Flüssen lädt die Vorschau nah dran mehr Kacheln, weil sie Flüsse weiter verfolgt: an der Nordsee 107 statt 85 Dateien, in Tirol 118 statt 57.
- Zwischen zwei Stellungen über 100 % können bis zu 8 Flusskanten den Platz wechseln, und einzelne Hügel werden beim Erhöhen zu Pässen. Die Zahl der Hügel und Flusskanten nimmt nie ab.
- In dünn besiedelten Gegenden bleiben einige Nummern frei, weil die Ortssuche höchstens eine feinere Kachelstufe nachlädt.
- Breite Kanäle, die in den Kacheln nur als Fläche stehen, fehlen, etwa der Nordseekanal westlich von Amsterdam.

### Kartenmodus

- Die Vorschau zeigt Orte ohne Nummern. Die Nummern stehen erst im übernommenen Plan.
- Bis zum fertigen Plan, gemessen ohne Grafikkarte mit den echten Diensten bei 37 km je Feld (Chromium, Zeichenfläche im Hauptspeicher):

  | Felder | erstes Öffnen | nach dem Verschieben |
  | --- | --- | --- |
  | 32 × 24 | 7 s | 3 s |
  | 46 × 34 | 8 s | 3 s |
  | 66 × 51 | 10 bis 12 s | 4 s |

  Mit nachgebildeter Grafikkarte wie in den Browsertests sind es 11, 17 und 35 s, weil das Planbild dann erst beim Senden aus dem Worker und sehr langsam gerastert wird. Die Zeit bis zum fertigen Plan ist mit echter Grafikkarte nicht gemessen.
- Keine Touchgesten. `Strg` + Mausrad zählt wie Spreizen mit zwei Fingern.
- Mit Grafikkarte sind es 60 Bilder je Sekunde, auch im Hochgebirge und bei 46 × 34 und 66 × 51 Feldern. Ein Block braucht dabei im Median (Fenster 1536 × 779):

  | Felder | Hamburg | Schweiz | Tirol |
  | --- | --- | --- | --- |
  | 46 × 34 | 3 ms | 4 ms | 8 ms |
  | 66 × 51 | 3 ms | 3 ms | 7 ms |

  Mit nachgebildeter Grafikkarte, wie in den Browsertests, bleibt die Rate bei höchstens 20.
