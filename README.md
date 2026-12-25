# HexRailMap Editor

Draw, generate from real geography and print maps for Dampfross / Railway Rivals. The app runs entirely in your browser, with no server of its own and no account. The interface is currently in German.

This is an unofficial fan project, not a product of the makers or publishers of the game. The code was written with the help of AI.

**Play it online:** <https://tobikrs.github.io/hexrailmap-editor/>

![The editor with the example plan of Germany](docs/screenshot.png)

## What it does

- Draw a plan by hand: terrain, rivers, borders, places, special destinations and ferries.
- Or lay a frame over the real world and get a finished plan of the landscape there.
- Check whether the plan can be played.
- Rest the pointer on a real town to see a photo and two sentences about it.
- Print it on your own printer or make a PDF for a print shop.

## Getting started

You need Node 26. In the folder of this repository:

```bash
npm install
npm run dev
```

Then open `http://localhost:5173` in your browser. Press `Ctrl + C` in the terminal to stop.

## A tour

### First steps

On the first start, type the name of a place, and the generator looks for it on the real map. Or choose one of three ways: “Plan aus echter Landschaft” (plan from real landscape), “Leerer Plan” (empty plan) and “Beispiel öffnen” (open example). After that, the app always opens the plan you edited last. New plans, files and examples are available at any time in the “Datei” (file) menu at the top left.

### Looking around

“Datei” > “Beispiel öffnen” loads Germany (A3 portrait), the North Sea coast or Switzerland (both A3 landscape). The same plans are in [`beispiele/`](beispiele/), together with their PDFs.

### From real landscape

“Echte Landschaft” (real landscape, key K) shows the world in full screen: the blue frame stays put, and the landscape lies underneath. If the plan is already on the map, the button reads “Ausschnitt ändern” (change excerpt) and opens exactly at its position, with its settings. In the “Datei” menu, “Neuer Plan aus Landschaft” (new plan from landscape) takes you straight to the place search.

- Search for a place at the top, drag with the mouse, zoom with the mouse wheel or the buttons.
- Under “Größe” (size) you choose A3, A2, A1 or “Eigene” (custom), each in landscape or portrait; A3 landscape is the default. Centre and zoom step stay the same when you switch. If an area you searched for is much taller or wider than the frame, the app offers the other format.
- Up close (under 15 km per field), an overview map at the bottom left shows where the frame lies. You can hide it.
- On the left are the size, sliders for hills, rivers and place numbers, and “Weitere Städte als rote Punkte” (more cities as red dots). 100 % is the usual amount; the terrain decides how many hills you get.
- Choose “Ausland abgrenzen” (mark off other countries) and one or more home countries: a red border runs around them. The special destinations at the border are named after major cities of the neighbouring countries or after the countries themselves.
- Terrain and rivers appear at once. Places, ferries and special destinations follow as soon as the map is at rest.
- “Neuen Plan anlegen” (create new plan) or “Ausschnitt übernehmen” (apply excerpt) replaces the plan, and `Ctrl + Z` brings the old one back. “Abbrechen” (cancel) or `Esc` leaves everything as it was.
- Keyboard: arrows move (further with Shift), `+` and `-` zoom, `0` jumps to the start, `/` searches, Enter applies.
- “Alle Quellen” (all sources) at the bottom right shows where the data comes from.

Afterwards, the “Echte Karte” (real map) slider at the bottom right of the editor fades in the landscape behind the plan. Search, map mode and the info about a town need an internet connection, nothing else does.

### Editing

- The tools are on the left: paint and fill terrain, draw rivers and borders along the edges, set places, special destinations and towns without a number (red dots), and create ferries between two coastal fields. The eraser removes what you have drawn and turns terrain back into flat land. Under the pointer, the map shows what a click would hit.
- Nobody may build across a border (“Grenze” (border) tool, key L). If a border, together with water and the map rim, seals off an area, that area is unreachable, and the check names the places in it; an open line separates nothing. A river and a border may share an edge.
- The pale strip at the map rim is not part of the game. It takes over the terrain of the neighbouring fields; you can change it with the brush, fill and eraser. You can draw and erase borders there, too.
- The next step is always shown at the top centre, for example “Zweiten Hafen anklicken” (click the second harbour).
- The same box is the search: click it or press `/`, then type a keyword such as “Meer” (sea), “Berlin” or “drucken” (print) and press Enter. Left empty, it shows what you might do next.
- Select a place or a ferry to see its details next to it. Large cities can carry up to three dice numbers.
- On the right are “Ausschnitt ändern” or “Echte Landschaft”, “Ortsliste” (list of places), “Prüfung” (check), “Speichern” (save) and “Drucken” (print), with zoom and “Echte Karte” below.
- “Ortsliste” lists all places by number. “Neu nummerieren” (renumber) below it hands out the numbers of the [dice](#dice) again, region by region. If you give a place a number that is already taken, you take it away from the other place; the list shows the numbers that have become free.
- “Prüfung” names whatever gets in the way of playing, such as duplicate numbers or unreachable places; free numbers are only a hint. Click a finding to jump to the spot.
- Undo with `Ctrl + Z`. The question mark at the top right (key `?`) shows all shortcuts.

### About a town

On a plan from real landscape, rest the pointer for a moment on a place, special destination or red dot: a card shows a photo, the name, two sentences from the German Wikipedia with a link to read on, and who took the photo under which license. It works with the tools “Auswählen” (select) and “Schieben” (pan), stays while the pointer is on the place or the card, and `Esc` closes it. If a place is selected, for instance in the list of places, the same stands beside the plan.

The card asks Wikimedia, only when you rest on or select a place; “Datei” > “Ortsinfo aus der Wikipedia” switches it off, and the browser remembers that. Where no article matches the name and position, nothing appears. Plans drawn by hand have no position, so they show none.

### Dice

New plans are played with two d6, that is, with the place numbers 11 to 66. To use other dice, click “Ändern” (change) next to “Würfel” (dice): in map mode above the “Ortsnummern” (place numbers) slider, in the editor at the bottom of the list of places.

- Use plus and minus to set how many d4, d6, d8 and d10 you play with: two or three dice. Each one gives one digit of the number; with three dice, the first counts only half.
- Right below you see the upper limit, the number range, an example roll and whether that many numbers suit the format. The hint does not block anything.
- In map mode, the plan is computed again. If “Ortsnummern” was at its maximum, the slider stays there. Above it you see how many numbers are actually assigned.
- In the editor, you choose what happens to assigned numbers: “Behalten” (keep) or “Neu verteilen” (redistribute). If numbers are dropped, the panel names the affected places beforehand. Places, terrain and manual work remain, and one `Ctrl + Z` restores the previous state. New places do not appear by themselves.

### Saving

The app keeps saving in the browser as you work. “Speichern” (`Ctrl + S`) puts a `*.dampfross.json` file into your download folder. Use the file to share a plan and as a backup: the browser copy is lost when you clear your browser data. “Datei” > “Datei öffnen” (open file, `Ctrl + O`) loads the file again, and so does dragging it into the window.

A new plan, a file or an example replaces the plan in the editor without asking. The previous one is not lost: “Datei” > “Frühere Pläne” (earlier plans) shows the last ten. Preferably open the editor in one window only, as only the latest state is saved.

### Printing

“Drucken” (`Ctrl + P`) opens the dialog. On the left you choose who the file is for, on the right you see the finished pages.

**Printing yourself** (A3, A4 on several sheets, also scaled down):

1. Choose the paper. “Mit Beiblatt” (with supplement sheet) appends the list of places, building costs and legend on A4: one page up to 36 numbers, several above that. The dialog states how many.
2. Click “PDF speichern” (save PDF) and open the file.
3. In the print window, select **“Actual size”** (“Tatsächliche Größe”) or 100 %, not “Fit to page” (“An Seite anpassen”).
4. Measure the control bar: it must be 100 mm long, and a field then measures 12 mm (slightly less when scaled down).

Trim A4 sheets at the cut marks and glue them onto the marked glue edge; the order is printed at the bottom of each sheet. If the supplement sheet goes into the same file as A3, your printer needs both formats. Otherwise, print the pages one by one.

**For a print shop** (one A3, A2 or A1 sheet, the smallest the plan fits on):

1. Choose “A3, ein Bogen” (A3, one sheet), or A2 or A1. For plans larger than A3, this is already selected. Plans larger than A1 do not fit on any single sheet.
2. Enter “Beschnitt je Seite” (bleed per side) from the print shop's data sheet (default 3 mm, 0 to 20 mm). Below it you see how large the file will be. The dashed line in the preview is the trim edge.
3. Click “PDF speichern”. With “Mit Beiblatt”, a “Beiblatt speichern” (save supplement sheet) button appears, because the supplement sheet is a separate A4 file.

The file has CMYK colours, embedded fonts, `TrimBox` and `BleedBox` and no cut marks. It is not PDF/X. Compare it with the print shop's data sheet before ordering: on A3, there are 10 mm between trim edge and map, and some shops require 15 mm. Source credits and the legend's explanations are smaller than the 6 pt that some name as the minimum size.

## Reporting bugs and wishes

“Fehler oder Wunsch melden” (report a bug or a wish) is at the bottom of the help, on the page “Über, Quellen, Datenschutz” and in messages about faults of the app. Before anything goes to GitHub, a window shows all that goes along: version, browser, size of the plan, error text and, only if you tick it, the map excerpt. The title of your plan, place names, file name and search word are removed. GitHub then opens with the form filled in, and nothing is submitted until you do it there. Reports are public and need a free GitHub account.

This is a hobby project, with no promise when you will get an answer.

## Data sources

The maps, the example plans in [`beispiele/`](beispiele/) and the stored test data in [`tests/fixtures/`](tests/fixtures/) contain data from [OpenStreetMap](https://www.openstreetmap.org/copyright), © OpenStreetMap contributors, available under the Open Database License (ODbL). Map tiles come from [OpenFreeMap](https://openfreemap.org/) © [OpenMapTiles](https://openmaptiles.org/), elevations from [Terrain Tiles](https://github.com/tilezen/joerd/blob/master/docs/attribution.md), coasts, major rivers and country areas from [Natural Earth](https://www.naturalearthdata.com/), and the place search is [Photon](https://photon.komoot.io/). The info about a town comes live from the [German Wikipedia](https://de.wikipedia.org/) (texts under CC BY-SA), [Wikidata](https://www.wikidata.org/) and [Wikimedia Commons](https://commons.wikimedia.org/) (photos, each with its own license); nothing of it is stored in the plan or the print. The app lists all credits under “Über, Quellen, Datenschutz” (about, sources, privacy).

## Running your own copy

`npm run build` writes the app into `dist/`, which any web server can deliver. Who runs the copy is told by settings in the environment of the build:

| Variable | Effect |
| --- | --- |
| `VITE_CONTACT_NAME`, `VITE_CONTACT_EMAIL` | Both together appear under “Kontakt” (contact), otherwise “Folgt in Kürze” (coming soon). |
| `VITE_IMPRINT_ADDRESS` | Postal address, lines separated by line breaks or `\n`. Together with the name it adds an “Impressum” (imprint), without it there is none. |
| `VITE_RELEASE` | `1`: the app shows the version number of `package.json` and links to the tag `v<version>`. Otherwise it shows “Entwicklungsstand” (development state) and links to the commit of the build. |

The page also names GitHub Pages as its host and the services above as recipients of data; check this text if you host it elsewhere.

## Releases

For maintainers. Every pull request becomes one commit on `main` (“Squash”). Its title decides what happens:

| Title starts with | Meaning | Version |
| --- | --- | --- |
| `fix:` | a bug is gone | 1.0.0 → 1.0.1 |
| `feat:` | something new for users | 1.0.1 → 1.1.0 |
| `feat!:` | a big change, old plans still open | 1.1.0 → 2.0.0 |
| `chore:`, `docs:`, `test:` | not visible to users | no release |

Write the title for the people who use the app, for example `fix: keep ferries when turning the plan`. It becomes the line in the change log.

1. After every merge, a pull request called “chore: version …” collects what is new. It stays open until you want to publish.
2. Try the version first: `npm run preview:release` builds and starts what would go online, only without contact and imprint.
3. Open that pull request, start its checks with “Approve workflows to run” and merge it. Leave its title and its label alone, they create the release.
4. The same workflow creates tag and release, builds the app and puts it online.

**Release notes of your own:** right before merging, replace the text between the two lines `---` in the description. It has to start with the heading, for example `## 1.0.0`; without the heading the release stays empty, without the lines there is none. The next merge into `main` overwrites the text, so keep a copy.

**Something is broken online?** Revert the pull request or add a `fix:`, then publish as usual. If the broken version introduced a new file format, only fix forward: otherwise plans saved in the meantime could no longer be opened.

The workflow is switched off until the repository variable `RELEASE_ENABLED` is set to `true`, and it only works in `tobikrs/hexrailmap-editor`.

## License

[GNU Affero General Public License 3.0](LICENSE) (AGPL-3.0-only). The license texts of the shipped packages are collected by the build and shown in the app.

## More

Building costs are in `src/core/rules.ts` and follow the English Railway Rivals rules. If your rule book differs, change them there. For the structure and development commands, see [`CLAUDE.md`](CLAUDE.md).
