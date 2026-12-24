# Entscheidungen

Während der Umsetzung getroffen, gegliedert nach Arbeitsabschnitten. Die Vorgaben stehen in [`anforderungen.md`](anforderungen.md), der heutige Aufbau in [`architektur.md`](architektur.md).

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

- **Seen heller als das Meer**, weiße Fährlinien mit dunklem Saum, damit sie auch über Land zu sehen sind.
- **ß wird auf der Karte zu ẞ**, nicht zu SS.
- **Sonderziele heißen S1–S6** und sind gefüllte rote Sechsecke. So sind sie nicht mit Würfelnummern zu verwechseln.
- **Feldkoordinaten:** Buchstabe für die Reihe, Zahl für die Spalte (C5).
- **Vergebene Nummer wählen entzieht sie dem anderen Ort** (vom Nutzer geändert, 23.12.2026). Ein Tausch risse Nummern einer Gegend auseinander. Die frühere Nummer wird frei: Eine Meldung nennt sie, Eigenschaften und Ortsliste zeigen bis zu zwölf freie Nummern, Orte ohne Nummer sind in der Liste markiert. „Neu nummerieren“ ordnet auf Wunsch alles.
- **Neuer Plan und Datei öffnen sind rückgängig zu machen**, deshalb gibt es keine Warnabfrage.
- **Der Radierer macht auch Gelände zu Flachland** (vom Nutzer geändert, 23.12.2026). Setzt der Zug auf einem Ort, einem Fluss, einer Grenze oder einer Fähre an, verschont er das Gelände; sonst verschwänden mit dem Fluss auch die Hügel daneben. Im Gelände angesetzt, radiert er alles auf seinem Weg.
- **Mausrad zoomt, Trackpad verschiebt**, Spreizen zoomt.
- **Schrift Fira Sans** (OFL) aus `@expo-google-fonts/fira-sans`, weil das Paket TTF-Dateien enthält.

## Etappe 2

- **A4 zerschneidet den ganzen A3-Bogen** samt Streifen in gleich breite Teile. Titel, Legende und Kontrollstrecke verteilen sich dadurch auf die Blätter.
- **Verkleinert wird nur die Karte**, nie der Streifen. Die Kontrollstrecke misst deshalb immer 100 mm.
- **Kleinere Pläne werden nicht vergrößert**, größere auf mehrere Blätter verteilt oder auf Wunsch auf 1 × A3 bzw. 2 × A4 verkleinert. Die Ausrichtung wählt das Programm nach der kleinsten Blattzahl.
- **Schriften ganz eingebettet** (rund 0,5 MB je PDF). Mit Teileinbettung verlor `pdf-lib` bei Fira Sans einzelne Buchstaben.
- **Klebekante nur im Blattrand markiert**, nicht auf der Karte.
- **PNG mit 300 dpi**; bei sehr großen Plänen weniger, weil Browser die Bildgröße begrenzen.
- **Unterbrochene Fähren werden nicht gedruckt**, der Druckdialog weist darauf hin. Eine Fähre ist unterbrochen, wenn nach dem Umbau des Geländes kein Weg über Wasser mehr zwischen ihren Häfen liegt. Es gibt dann keinen Verlauf zum Zeichnen, und im Spiel wäre sie nicht nutzbar. Im Editor bleibt sie rot gestrichelt stehen, damit man sie reparieren oder löschen kann.

## Etappe 3

- **Hügel in Gruppen bis 15 Felder** mit Durchlässen, auch einzeln, wie im Original. Ausgewählt nach echter Höhe, siehe [„Hügel, große Flüsse und Grenzen nach Maßstab“](#hügel-große-flüsse-und-grenzen-nach-maßstab).
- **Kein Zufall im Generator**, deshalb gibt es keinen Startwert.
- **Schmale Seen und Inseln werden übertrieben**, damit man die Gegend erkennt, auch wenn ein Feld nur teilweise Wasser oder Land ist.
- **Seen bis 2 Felder direkt am Meer werden Meer.**
- **Sonderziele ohne Heimatland** sind wichtige Städte am Rand oder knapp außerhalb des Ausschnitts; sie stehen dann auf dem nächsten Randfeld.
- **Sonderziele mit Heimatland** führen in die Nachbarländer, je eines an der gemeinsamen Grenze. Im Generator wählbar (vom Nutzer entschieden, 23.12.2026): eine wichtige Stadt des Nachbarlands (Vorgabe) oder das Land selbst.
  - Als Stadt gilt die wichtigste, die die Kartendaten für das Land nennen, meist die Hauptstadt. Das Ziel steht auf dem Grenzfeld, das ihr am nächsten liegt. Kennen die Daten keine Stadt, steht dort das Land.
  - Bei mehr als sechs Nachbarn zählen Abstand und Länge der Grenze: Deutschland bekommt Dänemark, Polen, Tschechien, Österreich, Frankreich und die Niederlande, nicht Belgien, Luxemburg und die Schweiz.
  - Ein Land zählt auch, wenn die Grenze knapp außerhalb des Plans verläuft. Es muss aber mit einem Teil im Ausschnitt liegen.
  - Bei weniger als sechs füllen Städte der Heimat auf, solange dadurch keine Würfelnummer wegfällt. Kleine Länder haben deshalb manchmal weniger als sechs Sonderziele.
- **Fähren folgen echten Linien:** zuerst Inseln mit Ort, dann Strecken, die an Land mindestens 12 Felder Umweg sparen. Eine Fahrt endet im ersten fremden Hafen.
- **Ausland:** Grenzen nach Natural Earth (faktischer Stand), mit Hinweis im Dialog. Kein Land ist vorausgewählt.
- **Quellenangaben** wörtlich nach den Vorgaben der Anbieter, bei den Höhen je nach Region. Sind sie lang, laufen sie im Druck quer unter dem ganzen Streifen.
- **Eigener schlichter Kartenstil** statt eines fertigen: Er zeigt nur, was der Generator auswertet.
- **Der Ausschnitt ist nach dem Laden fest.** Regler wirken sofort, ein anderer Ausschnitt lädt neu.

## Mehrfachnummern

### Vom Nutzer am 23.12.2026 gewünscht

- **Große Städte haben mehrere Nummern**, wie im Original. Es bleiben 36 Nummern, ein Plan hat entsprechend weniger Orte. Die Nummern einer Stadt liegen nebeneinander in derselben Zehnergruppe. Von Hand ist alles änderbar.

### Selbst entschieden

- **Höchstens drei Nummern je Ort**, auch von Hand. So viele hat Berlin im Original; mehr passen nicht lesbar in den Ring.
- **Wer mehrere bekommt:** Nur Großstädte und Hauptstädte. Verglichen wird nach Rang in den Kartendaten, Hauptstädte zählen 3 Ränge besser. Drei Nummern gibt es ab 4 Rängen Vorsprung vor der nächsten Stadt. Zwei bekommen höchstens vier Städte, geschnitten wird beim größten Abstand; gleichrangige Städte werden nie getrennt. Stadtteile bekommen nur eine.
- **Zusätzliche Nummern verdrängen die zuletzt gewählten**, also unwichtigsten Orte. Auswahl und Abstände sind sonst unverändert.
- **Gegenden mit genau sechs Nummern:** Kein Ort wird auf zwei Zehnergruppen verteilt, auch wenn eine Gegend dadurch weniger geschlossen liegt.
- **„Neu nummerieren“ behält die Anzahl je Ort**, legt aber von Hand verstreute Nummern wieder nebeneinander. Orte ohne Nummer bekommen eine, solange welche frei sind.
- **Vergebene Nummern:** Ändern und Hinzufügen nehmen die Nummer dem anderen Ort weg; eine Meldung nennt ihn und was ihm bleibt.
- **Drei Nummern stehen als „34/“ über „35/36“**, sonst wären sie auf dem verkleinerten A4 kaum lesbar.
- **Der Regler im Dialog zählt Nummern**, nicht Orte.

## Etappe 4

- **Schwere der Befunde:** Fehler ist, was das Spiel verhindert (fehlende oder doppelte Nummern, unbebaubarer oder unerreichbarer Ort, fehlerhafte Fähre). Fehlende Sonderziele, leere Namen, Orte ohne Nummer und dichte Orte sind Warnungen.
- **„Zu dicht“ heißt direkt benachbart.** Der Generator hält immer mindestens zwei Felder Abstand, strenger wäre bei erzeugten Plänen falsch.
- **Hauptnetz** ist der Verbund mit den meisten Orten. Meer, See und Ausland sind wie beim Generator nicht bebaubar, verbinden also nicht; Fähren schon.
- **Die Prüfung ist zugeklappt**, die Zahl der Befunde immer sichtbar. Seit dem Design-Durchgang steht sie als Schaltfläche in der Kopfleiste.
- **Beiblatt immer A4 hoch**, auch zur A3-Karte, im Druckdialog anfangs abgewählt. Es entsteht nur im PDF, nicht als PNG oder SVG.
- **Beiblatt mit Feldkoordinate je Ort**, damit man ihn auf dem Plan findet. Städte mit mehreren Nummern stehen bei jeder.
- **Kosten stehen auf dem Beiblatt in einer eigenen Tabelle**, die Legende darunter wiederholt sie nicht.
- **Beispiele:** Deutschland (38 km je Feld, nur Deutschland als Heimat), Nordseeküste und Schweiz mit den Ausschnitten der Referenzpläne.

## Design-Durchgang

### Vom Nutzer am 23.12.2026 gewünscht

- **Schlicht und modern, der Plan als Hauptsache:** hellgraue Arbeitsfläche, weißer Plan, Signalrot nur für Auswahl und Hauptaktion, feine Linien statt Schatten, drei Schriftgrößen, Startansicht nur ohne Sicherung.

### Selbst entschieden

- **Akzentrot `#d4370f`**, etwas gelber als das Rot der Karte (`#d8232a`). Auf der Karte trägt die Auswahl zusätzlich weiße Anfasser an den Ecken, damit sie keinem Ortsring und keiner Grenze gleicht.
- **Fehler sind dunkelrot und haben immer ein Zeichen**, Warnungen ein ockerfarbenes. Löschen-Knöpfe sind neutral, weil Rückgängig genügt.
- **Vorschau unter dem Zeiger in Schwarz**, nicht in Rot: durchgezogen für Anlegen und Auswählen, gestrichelt für Löschen und Gesperrtes. Pinsel und Füllen zeigen die künftige Farbe.
- **Werkzeuge mit kurzem Namen unter dem Zeichen** statt nur Zeichen, damit man sie ohne Tooltip findet.
- **Neu, Öffnen und Beispiel im Menü „Datei“**, Speichern und Prüfung bleiben direkt in der Kopfleiste.
- **„Erzeugen“ heißt jetzt „Generieren“**, wie vom Nutzer für die Kopfleiste genannt.
- **Eigenschaften liegen über der Karte.** Beim Einpassen bleibt rechts dafür Platz frei, so springt nichts und nichts wird verdeckt.
- **„Leerer Plan“ in der Startansicht legt sofort den Standardplan an.** Andere Größen gibt es über „Datei“ > „Neuer Plan“.
- **Regler, Kästchen und Auswahlpunkte sind schwarz**, damit das Rot selten bleibt.
- **Nach einer Fensteränderung wird neu eingepasst**, solange niemand gezoomt oder verschoben hat.

### Oberfläche „Lotse“, vom Nutzer am 23.12.2026 gewünscht

- **Stil von Variante D, Anordnung nach Variante A:** keine Seitenleiste, schlanke Elemente am Rand, die Karte im Vordergrund. Die vier anderen Oberflächen sind nach der Bestätigung des Nutzers entfernt. Dieser Abschnitt geht vor, wo er dem Zeichentisch oben widerspricht.
- **Fraunces statt Instrument Serif** für Überschriften, Titel und den nächsten Schritt, nach einem Schriftvergleich.

### Oberfläche „Lotse“, selbst entschieden

- **Senkrechte Leisten links und rechts, oben nur eine flache Zeile, unten nichts.** Auf breiten Fenstern begrenzt die Höhe die Karte. Auf niedrigen Fenstern (bis 740 Punkte) stehen die Werkzeugnamen neben statt unter den Zeichen, die Leiste wird breiter statt höher.
- **Nächster Schritt und Suche teilen sich ein Feld.** Unbenutzt zeigt es den Schritt, beim Anklicken oder mit `/` wird es zur Eingabe. Die früheren Vorschläge stehen dort als „Als Nächstes“ an erster Stelle.
- **Eigenschaften und Listen liegen über der Karte, nur solange man sie braucht.** Die Karte bekommt dafür keinen Platz reserviert, anders als beim Zeichentisch. Liegt der gewählte Ort am rechten Rand, erscheinen sie links. Neben einer offenen Liste rückt bei einem Sprung stattdessen die Karte.
- **Hauptknopf ist „Drucken“**, schwarz wie in Variante D.

## Abnahme

- **In welchem Land ein Ort liegt**, entscheiden die Länderflächen in seiner Umgebung, aber nur diesseits der genauen Grenzlinien aus den Kartenkacheln. Die Flächen allein sind an Grenzen 1–2 km ungenau und schlügen etwa Passau Österreich zu.
- **Mit Heimatland wird nachgeladen**, bis 60 inländische Orte zur Wahl stehen, sonst blieben Nummern unvergeben. Nachgeladene Orte bekommen einen Abzug und füllen deshalb vor allem auf, statt etwa Passau zu verdrängen.
- **Ein Inselort an einer Fähre** hält einen wichtigeren Ort nur zwei Felder auf Abstand, unwichtigere wie bisher bis zu vier.
- **„Frühere Pläne“ statt Warnabfrage:** Ein neuer Plan, eine Datei oder ein Beispiel ersetzt den Plan weiter ohne Rückfrage. Der bisherige bleibt aber auch nach dem Neuladen erhalten, höchstens zehn, ohne leere Pläne.
- **Zwei Fenster:** Gesichert wird der letzte Stand, mit Meldung. Der verdrängte kommt zu den früheren Plänen, je Fenster nur einmal. Ein Abgleich beider Pläne wäre für einen einzelnen Nutzer zu viel Aufwand.
- **Beim Schließen der Seite** schreibt die App in den `localStorage`, weil IndexedDB dann nicht mehr fertig wird. Beim nächsten Start wandert der Stand in die übliche Sicherung.

## Kartenrand

### Vom Nutzer am 23.12.2026 gewünscht

- **Die angeschnittenen Felder zwischen Plan und blauem Rahmen zeigen Gelände**, blasser als im Spiel. Meer, Gebirge, Ländergrenzen und Flüsse gehen bis zum Rahmen weiter; die Felder gehören erkennbar nicht zum Spiel.

### Selbst entschieden

- **Der Rand füllt sich von allein:** Ein Randfeld zeigt, was die meisten Nachbarfelder im Plan haben. So stimmen auch ältere Pläne ohne neues Dateiformat. Gespeichert wird nur, was davon abweicht (`rim` in der Plandatei).
- **Malen, Füllen und Radieren gehen auch am Rand.** Was dem automatischen Zustand entspricht, folgt wieder den Nachbarfeldern. Orte, Flüsse und Fähren lassen sich dort nicht setzen.
- **Deutlich kein Spielfeld:** kein Raster, keine Wellen, keine Koordinaten, Flachland hellgrau statt weiß, dazu eine graue Linie um die Spielfelder.
- **Flüsse verlängern sich selbst** um eine Kante bis zum Rahmen, wenn sie an der Plankante enden. Am Randwasser enden sie, dort münden sie.
- **Der Generator nimmt Meer, Seen und Ausland am Rand aus den Kartendaten.** Hügel folgen den Nachbarfeldern, weil ihre Auswahl vom ganzen Plan abhängt.

## Ortszeichen und Stadtpunkte

### Vom Nutzer am 23.12.2026 gewünscht

- **Orte wie im Original:** ein dicker roter Rand, der innen am ganzen Feld umläuft, darin die Nummer. Das kleine Sechseck in der Feldmitte entfällt.
- **Städte, die nicht mitspielen, als rote Punkte** in der Feldmitte mit dem Namen daneben; von Hand setzbar, beim Generieren an- und abwählbar.

### Selbst entschieden

- **Im Rand ist das Feld weiß**, auch auf Hügeln: Das Bauen in einen Ort kostet immer dasselbe. Das Gelände schaut nur als schmaler Streifen an der Feldkante hervor, die Statuszeile nennt es.
- **Sonderziele füllen das ganze Feld rot**, tintensparend als doppelter Rand.
- **Neben Flüssen und Grenzen rückt der Rand nach innen,** auch neben den blassen am Kartenrand, und bleibt rundum gleich stark, mit einem schmalen Abstand; sonst verschmölze die rote Grenze mit ihm. Die Nummer steht in der Mitte des Rands. Fähren enden am Rand.
- **Ein Stadtpunkt ist eine dritte Ortsart** (`dot`) ohne Nummer. Prüfung, Nummerierung und Beiblatt übergehen ihn. Er darf auch im Ausland liegen, nur nicht im Wasser. In der Ortsliste steht er in einer eigenen Gruppe.
- **Generator, Vorgabe an:** höchstens ein Punkt je 48 Felder (16 auf dem Standardplan), mindestens zwei Felder neben Orten und drei neben anderen Punkten. Mit Heimatland abwechselnd heimische und fremde Städte, sonst lägen auf der Deutschlandkarte alle im Ausland. Orte und Nummern bleiben mit und ohne Punkte gleich.

## Grenze als Linie

### Vom Nutzer am 23.12.2026 gewünscht

- **Die Grenze zum Ausland wird wie ein Fluss behandelt und dargestellt.** Das Gelände „Ausland“ sah in der Auswahl aus wie ein Ort, dabei ist es eine Linie, die gezogen wird.

### Selbst entschieden

Diese Abschnitte ersetzen, was weiter oben über Ausland als Gelände steht.

- **Werkzeug „Grenze“, Taste L,** gleich nach „Fluss“ und genauso bedient. „Ausland“ entfällt als Gelände samt Taste 5.
- **Keine Bedingungen beim Zeichnen:** Jedes Stück ist erlaubt, auch ein offenes. Nur am Wasser liegt wie bisher keine rote Linie; wird ein Nachbarfeld zu Wasser, verschwindet sie dort, wie ein Fluss.
- **Bedeutung:** Eine Grenze lässt sich nicht überbauen, das Netz führt nicht über sie. Eine eigene Flächenlogik gibt es nicht: Abgeschnitten ist nur, was Grenze, Wasser und Kartenrand zusammen einschließen. Die Prüfung sagt dann „liegt hinter einer Grenze“, wenn der Ort ohne Grenzen erreichbar wäre. Eine Fähre führt an ihr vorbei.
- **Stadtpunkte** dürfen überall an Land liegen.
- **Am Kartenrand** lässt sich die Grenze zeichnen und radieren, anders als ein Fluss: Die Linien aus dem Generator und aus alten Plänen laufen dort weiter und müssen sich ändern lassen. Von Hand bis an die Plankante gezogen, verlängert sie sich wie ein Fluss selbst bis zum Rahmen, sofern dort noch keine Fortsetzung gezeichnet ist.
- **Fluss und Grenze auf derselben Kante:** Der Fluss bleibt auf der Kante, die Grenze säumt ihn auf der Seite, die sie abschneidet: zur Fläche mit weniger Orten hin, sonst zur kleineren.
- **Der Radierer** nimmt auf einer solchen Kante je Zug nur eine Linie, zuerst den Fluss.
- **Füllen** hält an einer Grenze nicht an, wie auch nicht an einem Fluss. Wer das Ausland anders färben will, malt es.
- **Dateiformat 4** mit `borders`. Ältere Pläne werden beim Öffnen umgewandelt, auch die Sicherung im Browser und „Frühere Pläne“: Auslandsfelder werden Flachland, die sichtbaren roten Kanten werden Grenzen. Zeigte ein Randfeld sonst etwas anderes als vorher, wird sein Gelände gespeichert.
- **Legende:** Linie „Grenze“, „nicht überbaubar“.

## Hügel, große Flüsse und Grenzen nach Maßstab

### Vom Nutzer am 23.12.2026 gewünscht

- **Hügel nach echter Höhe** statt nach festem Anteil: Mindesthöhe in Metern, Schwelle wächst mit dem Maßstab, flache Gegenden dürfen ganz ohne Hügel sein. Rund ein Drittel gilt als Richtwert nach oben, nicht als harte Grenze.
- **Hügel nach Aufwand für die Bahn:** Hügel stehen dort, wo eine Strecke erheblich mehr Aufwand wäre. In Gebirgen wie der Schweiz bleiben die Täler schmale freie Wege, die Grate dazwischen sind geschlossen. Anlass: Mit der reinen Höhenregel war die Schweiz zu leicht zu spielen.
- **Große Flüsse nach Rang:** weit draußen nur Ströme wie Rhein, Donau und Elbe, näher dran mehr.
- **Grenzen weniger wichtig:** mit wachsendem Maßstab dünner und blasser. Der Fluss hat Vorrang. Die Spielregeln zu Ausland und Sonderzielen bleiben.

### Selbst entschieden

- **Auf Flusskanten bleibt die Grenze als schmaler Saum sichtbar** und verschwindet auch weit draußen nie ganz. Über sie darf nicht gebaut werden; unsichtbar wäre die Regel nicht zu befolgen, und das Werkzeug „Grenze“ schiene am Fluss nichts zu tun.
- **Was „erheblich mehr Aufwand“ heißt:** Gemessen wird der tiefste Weg durch ein Feld. Liegt er weiter über den Tälern ringsum (Umkreis 2 Felder), als eine Bahn auf einer Feldbreite mit 3 % Steigung schafft, ist das Feld Hügel, frühestens ab 80 m und spätestens ab 300 m. Felder, die wie bisher aus ihrer Umgebung herausragen, zählen weiter.
- **Pässe liegen, wo der Aufwand am kleinsten ist.** Der höchste Pass zwischen zwei kleinen Gruppen schließt sich wieder, solange sie zusammen höchstens 15 Felder haben.
- **In reinem Hochgebirge ist bis zur Hälfte des Landes Hügel,** etwa in Tirol bei 6 km je Feld 49 %. Das liegt über dem Richtwert von einem Drittel; darunter wären die Grate zwischen den Tälern wieder offen.
- **Der Regler „Hügel“ läuft jetzt von „keine“ bis 200 %** wie der für Flüsse. Ein Anteil in Prozent der Felder passt nicht mehr, weil das Gelände ihn bestimmt. 100 % ist die vereinbarte Regel.
- **Ab 9 km je Feld kommen Flüsse aus der Liste, darunter wie bisher aus den Kacheln.** Der Regler verschiebt den Rang um zwei Stufen je Verdopplung; reicht die Liste nicht, kommen Flüsse aus den Kacheln dazu.
- **Ein Fluss der Liste, der bis zu drei Felder vor dem Meer endet, geht dorthin weiter.** Die Liste hört in breiten Mündungstrichtern auf, etwa bei Elbe und Weser.
- **Zeitweilige Flüsse fehlen in der Liste**, sonst stünden trockene Wüstentäler auf der Karte.
- **Die Hügelschwelle gilt für den ganzen Plan**, berechnet aus der Feldbreite in der Mitte. Bei Deutschland weicht sie am oberen und unteren Rand um rund 4 % ab.

## Live-Rechnung für den Kartenmodus

### Vom Nutzer am 23.12.2026 gewünscht

- **Beim Verschieben darf nichts springen.** Neue Orte erscheinen erst im Stillstand.
- **Küste „Land geht vor Meer“ und Städteflüsse** gelten so, wie sie im Spike abgenommen sind, samt bekannter Lücken.
- **Grenzen erscheinen nur mit gewähltem Heimatland,** in der Vorschau wie im fertigen Plan. Anlass: Ohne Heimatland verschwänden die Linien beim Anhalten.

### Selbst entschieden

- **Ein Block erscheint lieber später als falsch.** Reicht der mitgeladene Rand einmal nicht, wartet der Block auf die fehlende Kachel, statt sich nachträglich zu ändern.
- **Breite Flüsse sind im Kartenmodus immer Binnenwasser.** Bisher entscheidet der Ausschnitt: Die Unterelbe ist Meer, sobald die Nordsee mit auf dem Plan ist. Beim Verschieben würde sie die Farbe wechseln. Der Dialog „Generieren“ behält die alte Regel.
- **Im Kartenmodus sucht der Plan Orte in höchstens einer feineren Kachelstufe,** der Dialog in zwei. Die zweite kostet bei jedem Anhalten 100 bis 230 weitere Abrufe und brachte in drei dünn besiedelten Gegenden höchstens 4 Orte mehr.
- **Der fertige Plan lädt keine Höhen,** denn er übernimmt die Hügel der Vorschau.
- **Fällt der Höhendienst aus, bleibt die Vorschau stehen** und nennt den Grund. Ohne Höhen gäbe es Blöcke ohne Hügel, die sich später ändern.
- **Einzelne Flusskanten zwischen zwei Gewässern entfallen** ab 9 km je Feld auch in der Vorschau, wie im Generator.
- **Das Land je Feld hängt nur vom Ort ab,** in Vorschau und fertigem Plan nach derselben Regel. Vorher zählte an Küsten das nächste Landfeld im Ausschnitt und am Kartenrand nur der sichtbare Teil des Felds; beides wechselte beim Verschieben.
- **An Küsten und auf kleinen Inseln zählt das nächste Land der Welt.** Die Länderflächen lassen Helgoland und viele Schären aus. Gemessen wird bis zum Umriss, nicht über Feldnachbarn, sonst hinge das Ergebnis wieder vom Ausschnitt ab.
- **Auch am Kartenrand zählt das ganze Feld,** obwohl nur ein Teil zu sehen ist. Beim Verschieben um ein Feld wird es zum Spielfeld und behält so sein Land.
- **Die Länderflächen bestimmen die Grenze, nicht die genaueren Linien der Kartenkacheln.** So gibt es je Feld genau ein Land, und die Grenze ist immer geschlossen.
- **Die Regel gilt auch im Dialog „Generieren“.** Pläne ohne Heimatland bleiben unverändert, mit Heimatland ändern sich einzelne Kanten auf dem Kartenrand.
- **Zur Wahl als Heimat stehen im Kartenmodus Länder mit mindestens einem Feld.** Im Dialog reicht wie bisher ein Zipfel im Ausschnitt.
- **Weniger Flüsse unter 9 km je Feld: Die kürzesten fallen zuerst weg, immer als Ganzes.** Der Dialog verteilt ein Kontingent über den Plan, das spränge beim Verschieben. Die Länge eines Flusses hängt nur vom Ort ab.
- **Ein bleibender Fluss nimmt den mit, in den er mündet,** auch wenn dieser kürzer ist. Sonst bliebe der Nebenfluss ohne seinen Hauptfluss, etwa die Pitze ohne den Inn. So endet unter 100 % nichts neu im Leeren; geprüft in 19 Gegenden bei sieben Stellungen.
- **Kurze Verbindungen zwischen zwei verschiedenen Stellen an bleibenden Flüssen oder Seen bleiben,** damit das Netz zusammenhängt, bis zu einer Länge von 48 Feldern. Ein Ring verbindet nichts und entfällt, ebenso ein Bogen vom selben kleinen See zurück. Ein Seitenarm, der denselben Fluss verlässt und wieder erreicht, bleibt: Fiele er weg, könnten mehr Prozent weniger Flüsse ergeben. Das Meer zählt nicht als Verbindung, sonst blieben gerade die kleinsten Küstenflüsse stehen.
- **Mehr Flüsse unter 9 km je Feld: Auch kürzere benannte Flüsse zählen.** Was bei 100 % da ist, bleibt.
- **Ab 9 km je Feld verschiebt der Regler nur den Rang der Flussliste.** Der Dialog ergänzt darüber hinaus Flüsse aus den Kacheln nach Kontingent, das hinge wieder vom Ausschnitt ab.
- **Ortsnummern, rote Punkte und Sonderziele ändern nur den fertigen Plan,** die Vorschau bleibt dabei stehen.
- **Eine Nummer sagt, welche Blöcke gelten.** Die Seite zählt sie beim Verwerfen hoch, der Worker schickt dann alles neu. Vorher führten beide getrennt Buch, und nach einem Wechsel des Heimatlands fehlten Blöcke.

## Kartenmodus

### Vom Nutzer am 23.12.2026 gewünscht

- **Der blaue Rahmen steht fest, die Karte wandert darunter,** im Vollbild. Tempo und Handhabung sollen dem Spike entsprechen.
- **Beim Verschieben und Anhalten springt nichts.** Ausgenommen bleiben einzelne Küstenfelder und kleine Inseln unter 9 km je Feld.
- **Um den Rahmen liegen blasse Felder, nicht die echte Karte.** Der letzte Plan bleibt liegen, bis der nächste fertig ist.
- **Keine Staatsgrenzen,** solange kein Heimatland wählbar ist.
- **Der blaue Rahmen pulsiert beim Rechnen nur dezent.** Der umlaufende Streifen bleibt. Wo gleich etwas Neues entsteht, schimmern die Felder weich, wie bei Platzhaltern auf Webseiten.
- **Die Quellenangaben nehmen wenig Platz.**

### Selbst entschieden

- **Beim Zoomen** blenden die neuen Blöcke über den alten ein, statt zu springen. Dasselbe gilt für neu geladene Blöcke am Rand.
- **Das Licht im Rahmen ist blassblau,** weißes sähe man auf Flachland nicht.
- **Von den Quellen steht nur die Angabe von OpenFreeMap sichtbar,** in ihrem vorgeschriebenen Wortlaut; Höhendaten, Natural Earth und Suche zeigt „Alle Quellen“. In breiten Fenstern steht die Zeile neben der unteren Karte und kostet keine Höhe.
- **Zwei Worker:** einer für die Vorschau, einer für den fertigen Plan. Sonst stockt das Bild, während Orte berechnet werden. Beide teilen sich den Kachelspeicher und die sechs Abrufleitungen.
- **Ein Hinweis statt einer Rückfrage** vor dem Ersetzen eines bearbeiteten Plans. Übernehmen lässt sich rückgängig machen, der alte Plan liegt zusätzlich unter „Frühere Pläne“.
- **Was „von Hand bearbeitet“ heißt:** Der Plan weicht von dem ab, was Kartenmodus, „Generieren“ oder ein Beispiel geliefert haben. Umbenennen zählt nicht.
- **Ohne Kartenbezug** beginnt der Kartenmodus an der zuletzt besuchten Stelle, sonst über Deutschland.
- **Titel des übernommenen Plans:** der gesuchte Ort, wenn er im Rahmen liegt, sonst der bisherige, solange die alte Mitte im Rahmen liegt, sonst keiner.
- **Die Eingabetaste vor dem fertigen Plan** merkt das Übernehmen vor und führt es aus, sobald der Plan da ist.
- **Liegt der letzte Plan neben dem Rahmen,** zeigt er seinen blassen Kartenrand nicht; er stünde als Streifen auf echten Feldern.
- **Pfeiltasten** schieben um ein Feld, senkrecht um zwei Reihen, damit man wieder auf Feldern landet; mit Umschalt um acht.
- **Zur Suche und zum Zurückspringen** geht die Karte sofort an die neue Stelle, ohne Flug.
- **Messwerte mit Taste M** in der App, damit Bildrate und Blockzeit im eigenen Browser messbar sind.
- **Flüsse und der Zuschnitt des alten Plans stecken in fertigen Bildern,** Blockbilder entstehen ohne Grafikkarte. Anlass: Mit Grafikkarte fiel die Bildrate in Tirol auf 20 je Sekunde.

## Ein Einstieg für echte Landschaft

Umsetzung am 24.12.2026 nach freigegebenen Entwürfen.

- **Ein Weg statt zwei:** „Echte Landschaft“ und „Ausschnitt ändern“ führen in den Kartenmodus, dessen Spalte links alle Einstellungen trägt. Der Dialog „Generieren“ entfällt erst in einem eigenen Schritt.
- **Der Plan merkt sich seine Einstellungen,** ohne neue Formatnummer.

### Selbst entschieden

- **Die Länderliste zeigt auch gewählte Länder außerhalb des Rahmens,** mit dem Zusatz „nicht im Rahmen“, damit man sie abwählen kann.
- **Ein Plan mit Ort öffnet auch über „Neuer Plan aus Landschaft“ an seiner Stelle,** nur mit dem Zeiger in der Ortssuche.
- **Alle Hinweise des Generators stehen unter den Orten,** mit einem eigenen Zeichen.
- **Die Messwerte nennen die Zeit bis zum fertigen Plan,** damit sie sich auf einem Rechner mit Grafikkarte nachmessen lässt.

## Dialog „Generieren“ entfernt

Umsetzung am 24.12.2026, nach Abnahme des gemeinsamen Einstiegs. Ältere Einträge, die den Dialog nennen, beschreiben den Stand davor.

### Selbst entschieden

- **Der Generator in `geo/generate/` behält sein Verhalten,** auch wo der Kartenmodus andere Vorgaben mitgibt. Skripte und Tests nutzen ihn weiter.
- **Die echte Karte hinter dem Plan** nimmt selbst keine Eingaben mehr an; sie folgt dem Ausschnitt des Editors.

## Druckformate, Hochformat und Übersichtskarte

Umsetzung am 24.12.2026 nach freigegebenem Plan.

- **Das Feld bleibt 12 mm, das Papier bestimmt die Feldzahl:** A3 32 × 24 und 22 × 34, A2 46 × 34 und 31 × 51, A1 66 × 51 und 46 × 75. Die Plandatei speichert kein Format.
- **15 mm Rand bei A2 und A1** als Einzelbogen, 10 mm beim Selbstdrucken.
- **Vorschlag statt Automatik** für das Hochformat. **Ein fertiger Plan wird nicht gedreht.**
- **Übersichtskarte nur im Kartenmodus,** nur zur Anzeige.

### Selbst entschieden

- **Beim Annehmen des Vorschlags wird der Zoom neu eingepasst,** beim Wechsel über die Knöpfe bleiben Mitte und Zoomstufe.
- **„Deutlich höher als breit“ heißt Höhe zu Breite ab 1,25,** für das Querformat bis 0,8. Bei eigener Größe gibt es keinen Vorschlag.
- **Der Vorschlag verschwindet,** sobald der gesuchte Ort den Rahmen verlassen hat.
- **Ein Satz unter der Auswahl** nennt Feldzahl und Blätter, auch bei „Eigene“. Er ersetzt „füllt ein A3-Blatt“.
- **Die Übersichtskarte zeigt rund 2.500 km Breite,** mindestens aber das Dreifache des Rahmens, aus `countries-110m`.
- **Sie beginnt unter 800 Pixel Fensterhöhe zugeklappt.**
- **Die Klebekante zwischen Blättern untereinander steht hochkant** im linken Blattrand, weil dort kein Platz für eine waagerechte Zeile ist.
- **Die Befehlssuche kennt „Neuer Plan A2 hoch“ und so weiter,** zeigt diese Einträge aber nur beim Suchen.
- **Das Beispiel Deutschland** hat 31 km je Feld, damit das ganze Land im Rahmen liegt.

## Druckerei-PDF

Umsetzung am 24.12.2026 nach freigegebenem Plan.

- **Seite im Endformat plus Beschnitt,** `TrimBox` und `BleedBox`, außen nur weißes Papier, keine Schnittmarken. Vorgabe 3 mm, 0 bis 20 mm.
- **Feste CMYK-Werte für gestrichenes Papier,** keine Umrechnung. Schrift und graue Linien sind reines Schwarz ohne Buntfarben.
- **Koordinaten in 2,12 mm (6 pt).** „AA46“ und „BW46“ passen ins Feld, auch neben Fluss und Grenze.
- **Die PDFs zum Selbstdrucken bleiben in RGB und unverändert.**
- **Kein PDF/X versprochen.**

### Selbst entschieden

- **Eigener Knopf „Beiblatt speichern“** statt zwei Dateien auf einen Klick, die ein Browser still verschlucken kann.
- **Das Beiblatt für die Druckerei** ist A4 mit demselben Beschnitt wie die Karte, ebenfalls in CMYK.
- **Die gestrichelte Linie der Vorschau ist die Schnittkante;** außen davon liegt der Beschnitt.
- **Die Dateien heißen** „Titel Druckerei A2.pdf“ und „Titel Druckerei Beiblatt.pdf“, damit sie nicht mit dem PDF zum Selbstdrucken verwechselt werden.
- **Das Beschnittfeld erscheint nur,** wenn die Druckerei gewählt ist.
- **Verkleinerte Fassungen zum Selbstdrucken bleiben alle im Dialog,** auch A4 verkleinert bei großen Plänen.
- **PNG und SVG bleiben in Bildschirmfarben,** auch wenn die Druckerei gewählt ist.

## Würfel im Kern

Umsetzung am 24.12.2026 nach freigegebenem Plan.

- **Die Würfel gehören zum Plan,** nicht zu den Einstellungen des Generators, weil auch gezeichnete Pläne welche haben. Vorgabe sind zwei W6.
- **Jeder Würfel liefert eine Stelle,** nie die Summe. Der kleinere zählt vorn, so entstehen wenige große Gegenden.
- **Format 5 nur bei anderen Würfeln,** alle anderen Pläne werden unverändert gespeichert.
- **Freie Nummern sind ein Hinweis,** ein Fehler bleibt es nur ohne jede Nummer.
- **Bis zu N/9 Städte bekommen zwei Nummern,** die feste Grenze von vier entfällt. Höchstens drei je Ort.
- **Sonderziele bleiben sechs.**

### Selbst entschieden

- **Die Datei nennt bei drei Würfeln alle drei,** etwa `[4, 6, 6]`. Der Plan sah für den halbierenden Würfel eine 2 vor; dann wäre nach dem Öffnen nicht mehr bekannt, womit gespielt wird.
- **Reichen die Nummern beim Neuverteilen nicht,** geben zuerst Städte ihre zusätzlichen ab, ehe ein Ort leer ausgeht.
- **„Behalten“ ist nur vorgeschlagen, wenn es alle Nummern der alten Würfel weiter gibt,** auch wenn der Plan die wegfallenden gar nicht nutzt. Ohne vergebene Nummern ist es immer vorgeschlagen.
- **Stand die gewünschte Zahl auf der Obergrenze,** wandert sie beim Würfelwechsel mit.
- **Dreistellige Nummern einer Stadt stehen untereinander** in 3,4 mm, bei drei nicht aufeinanderfolgenden in 2,5 mm.
- **Das Beiblatt trennt keine Gegend auf zwei Spalten.** Bis 36 Nummern hat es zwei Spalten wie bisher.

## Würfel-Panel

Umsetzung am 24.12.2026 nach freigegebenem Plan.

- **Ein Panel für Kartenmodus und Editor.** „Nummern im Plan“ gibt es nur im Editor und nur mit vergebenen Ortsnummern.
- **Die Einschätzung zum Format sperrt nichts.** Ab 15 Feldern je Nummer „passt gut“, 10 bis 15 „wird eng“, darunter „zu viele“.
- **Wer nichts ändert, erzeugt keinen Schritt** zum Rückgängigmachen.

### Selbst entschieden

- **Die Lesehilfe ist die des Beiblatts,** etwa „Der W6 zählt vorn.“, danach der Beispielwurf.
- **Der Beispielwurf ist je Würfelsatz fest** und zeigt die Sonderfälle: die 10 als 0, die obere Hälfte des halbierenden Würfels.
- **Während des Rechnens steht „höchstens N“,** erst danach „vergeben von möglich“.
- **Die Zeile „Würfel“ steht in der Ortsliste immer,** auch bei leeren Plänen. Die Befehlssuche kennt sie nicht.
- **„Behalten“ bleibt bei einem Wechsel zwischen zwei- und dreistellig sichtbar,** ist aber gesperrt und nennt den Grund.
