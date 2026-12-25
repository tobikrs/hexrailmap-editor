# Decisions

Made during implementation, grouped by work stage. The requirements are in [`requirements.md`](requirements.md), the current structure in [`architecture.md`](architecture.md).

## Stage 0

- **`@sveltejs/ts-content-mapper` installed in addition:** without it, TypeScript 7 does not check any `.svelte` files. An official Svelte package.
- **Browser tests with Vitest** instead of a second test runner, with their own configuration `vitest.e2e.config.ts`.
- **e2e against the development server**, not against `dist/`. `verify` covers the build separately; it is not tested in the browser.
- **Additional strict TypeScript options**, including `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`.

## Stage 1

### Changed by the user on 23.12.2026

- **Map style:** straight lines and exact to the field like the original board instead of “softly drawn”. Flat land and abroad white, hills orange-brown with outline and hatching, water blue with wavy lines, rivers and red border straight on the field edges, places as red hexagon rings with names in capitals, ship symbol instead of anchor, field coordinates, blue frame.
- **Orientation:** pointy-top hexagons instead of flat-top. Standard plan 32 × 24 fields (390 × 252.9 mm) instead of 38 × 21. Plans in the old grid (format 1) are rejected, not converted.

### Decided independently

- **Lakes lighter than the sea**, white ferry lines with a dark edge so that they are visible over land, too.
- **ß becomes ẞ on the map**, not SS.
- **Special destinations are called S1–S6** and are filled red hexagons. This way they cannot be confused with dice numbers.
- **Field coordinates:** a letter for the row, a number for the column (C5).
- **Choosing a taken number removes it from the other place** (changed by the user, 23.12.2026). A swap would tear apart the numbers of a region. The former number becomes free: a message names it, properties and list of places show up to twelve free numbers, places without a number are marked in the list. “Neu nummerieren” (renumber) sorts out everything on request.
- **A new plan and opening a file can be undone**, so there is no confirmation prompt.
- **The eraser also turns terrain into flat land** (changed by the user, 23.12.2026). If the stroke starts on a place, a river, a border or a ferry, it spares the terrain; otherwise the hills next to a river would vanish with it. Started on terrain, it erases everything in its path.
- **Mouse wheel zooms, trackpad pans**, pinching zooms.
- **Fira Sans font** (OFL) from `@expo-google-fonts/fira-sans`, because the package contains TTF files.

## Stage 2

- **A4 cuts up the whole A3 sheet** including the strip into parts of equal width. Title, legend and control bar are thereby spread over the sheets.
- **Only the map is scaled down**, never the strip. So the control bar always measures 100 mm.
- **Smaller plans are not scaled up**, larger ones are spread over several sheets or, on request, scaled down to 1 × A3 or 2 × A4. The program chooses the orientation that needs the fewest sheets.
- **Fonts embedded in full** (about 0.5 MB per PDF). With subset embedding, `pdf-lib` lost individual letters of Fira Sans.
- **Glue edge marked only in the sheet margin**, not on the map.
- **PNG at 300 dpi**; less for very large plans, because browsers limit the image size.
- **Broken ferries are not printed**, and the print dialog points this out. A ferry is broken if, after the terrain has been changed, there is no longer a way over water between its harbours. There is then no course to draw, and it could not be used in the game. In the editor it remains, dashed in red, so that you can repair or delete it.

## Stage 3

- **Hills in groups of up to 15 fields** with passages, also single ones, as in the original. Selected by real elevation, see [“Hills, major rivers and borders by scale”](#hills-major-rivers-and-borders-by-scale).
- **No randomness in the generator**, so there is no seed.
- **Narrow lakes and islands are exaggerated** so that the area is recognisable, even if a field is only partly water or land.
- **Lakes of up to 2 fields right next to the sea become sea.**
- **Special destinations without a home country** are major cities at the edge of the excerpt or just outside it; they then sit on the nearest edge field.
- **Special destinations with a home country** lead into the neighbouring countries, one each at the shared border. Selectable in the generator (decided by the user, 23.12.2026): a major city of the neighbouring country (default) or the country itself.
  - The city is the most important one that the map data name for the country, usually the capital. The destination sits on the border field closest to it. If the data know no city, the country stands there.
  - With more than six neighbours, distance and length of the border count: Germany gets Denmark, Poland, the Czech Republic, Austria, France and the Netherlands, not Belgium, Luxembourg and Switzerland.
  - A country also counts if the border runs just outside the plan. However, part of it must lie within the excerpt.
  - With fewer than six, cities of the home country fill up, as long as no dice number is lost as a result. Small countries therefore sometimes have fewer than six special destinations.
- **Ferries follow real lines:** first islands with a place, then routes that save a detour of at least 12 fields on land. A trip ends in the first foreign harbour.
- **Abroad:** borders according to Natural Earth (de facto status), with a note in the dialog. No country is preselected.
- **Source credits** verbatim as the providers require, for elevations depending on the region. If they are long, in print they run across below the whole strip.
- **A plain map style of our own** instead of a ready-made one: it shows only what the generator evaluates.
- **The excerpt is fixed after loading.** Sliders take effect at once, a different excerpt loads anew.

## Multiple numbers

### Requested by the user on 23.12.2026

- **Large cities have several numbers**, as in the original. There are still 36 numbers, so a plan has correspondingly fewer places. A city's numbers lie next to each other in the same group of ten. Everything can be changed by hand.

### Decided independently

- **At most three numbers per place**, also by hand. That is how many Berlin has in the original; more do not fit legibly into the ring.
- **Who gets several:** only big cities and capitals. They are compared by rank in the map data, capitals count 3 ranks better. Three numbers are given from a lead of 4 ranks over the next city. At most four cities get two, cut at the largest gap; cities of equal rank are never separated. City districts get only one.
- **Additional numbers displace the places chosen last**, that is, the least important ones. Selection and spacing are otherwise unchanged.
- **Regions with exactly six numbers:** no place is split across two groups of ten, even if a region is less compact as a result.
- **“Neu nummerieren” keeps the count per place**, but puts numbers scattered by hand next to each other again. Places without a number get one as long as some are free.
- **Taken numbers:** changing and adding take the number away from the other place; a message names it and what it has left.
- **Three numbers are written as “34/” above “35/36”**, otherwise they would hardly be legible on scaled-down A4.
- **The slider in the dialog counts numbers**, not places.

## Stage 4

- **Severity of findings:** an error is what prevents the game (missing or duplicate numbers, a place that cannot be built on or reached, a faulty ferry). Missing special destinations, empty names, places without a number and crowded places are warnings.
- **“Too crowded” means directly adjacent.** The generator always keeps at least two fields of distance; being stricter would be wrong for generated plans.
- **The main network** is the connected group with the most places. As in the generator, sea, lake and abroad cannot be built on, so they do not connect; ferries do.
- **The check is collapsed**, the number of findings always visible. Since the design pass, it has been a button in the top bar.
- **Supplement sheet always A4 portrait**, also with the A3 map, unticked at first in the print dialog. It is produced only in the PDF, not as PNG or SVG.
- **Supplement sheet with a field coordinate per place**, so that you can find it on the plan. Cities with several numbers appear at each.
- **Costs have their own table on the supplement sheet**, and the legend below does not repeat them.
- **Examples:** Germany (38 km per field, Germany as the only home), North Sea coast and Switzerland with the excerpts of the reference plans.

## Design pass

### Requested by the user on 23.12.2026

- **Plain and modern, with the plan as the main thing:** light grey workspace, white plan, signal red only for selection and main action, fine lines instead of shadows, three font sizes, start view only without a saved copy.

### Decided independently

- **Accent red `#d4370f`**, slightly more yellow than the red of the map (`#d8232a`). On the map, the selection also has white handles at the corners so that it does not resemble a place ring or a border.
- **Errors are dark red and always have a symbol**, warnings an ochre one. Delete buttons are neutral, because undo is enough.
- **Preview under the pointer in black**, not in red: solid for creating and selecting, dashed for deleting and locked. Brush and fill show the future colour.
- **Tools with a short name below the symbol** instead of symbols only, so that you can find them without a tooltip.
- **New, open and example in the “Datei” (file) menu**, saving and check stay directly in the top bar.
- **“Erzeugen” (create) is now called “Generieren” (generate)**, as the user named it for the top bar.
- **Properties lie over the map.** When fitting, space is left free on the right for them, so nothing jumps and nothing is covered.
- **“Leerer Plan” (empty plan) in the start view creates the standard plan immediately.** Other sizes are available via “Datei” > “Neuer Plan” (new plan).
- **Sliders, checkboxes and radio buttons are black**, so that the red stays rare.
- **After a window resize, the view is fitted again** as long as nobody has zoomed or panned.

### “Lotse” interface, requested by the user on 23.12.2026

- **Style of variant D, layout of variant A:** no sidebar, slim elements at the edge, the map in the foreground. The four other interfaces were removed after the user's confirmation. This section takes precedence where it contradicts the drawing-table design above.
- **Fraunces instead of Instrument Serif** for headings, titles and the next step, after comparing fonts.

### “Lotse” interface, decided independently

- **Vertical bars on the left and right, only a shallow row at the top, nothing at the bottom.** On wide windows, the height limits the map. On low windows (up to 740 pixels), the tool names are beside the symbols instead of below them, so the bar gets wider instead of taller.
- **Next step and search share one box.** Unused, it shows the step; on click or with `/` it becomes an input. The earlier suggestions appear there first as “Als Nächstes” (next).
- **Properties and lists lie over the map only as long as you need them.** Unlike in the drawing-table design, the map reserves no space for them. If the selected place is at the right edge, they appear on the left. Next to an open list, the map moves instead on a jump.
- **The main button is “Drucken” (print)**, black as in variant D.

## Acceptance

- **Which country a place is in** is decided by the country areas around it, but only on this side of the exact border lines from the map tiles. The areas alone are 1–2 km inaccurate at borders and would, for example, assign Passau to Austria.
- **With a home country, more places are loaded** until 60 domestic ones are available, otherwise numbers would remain unassigned. The additionally loaded places get a penalty and therefore mainly fill up instead of, say, displacing Passau.
- **An island place on a ferry** keeps a more important place only two fields away, less important ones up to four as before.
- **“Frühere Pläne” (earlier plans) instead of a confirmation prompt:** a new plan, a file or an example still replaces the plan without asking. The previous one, however, is kept even after reloading, at most ten, without empty plans.
- **Two windows:** the latest state is saved, with a message. The displaced one goes to the earlier plans, only once per window. Reconciling both plans would be too much effort for a single user.
- **When the page is closed**, the app writes to `localStorage`, because IndexedDB no longer finishes then. On the next start, the state moves into the usual saved copy.

## Map rim

### Requested by the user on 23.12.2026

- **The cut-off fields between the plan and the blue frame show terrain**, paler than in the game. Sea, mountains, national borders and rivers continue up to the frame; the fields are recognisably not part of the game.

### Decided independently

- **The rim fills itself:** a rim field shows what most of its neighbouring fields in the plan have. This way, older plans are right, too, without a new file format. Only deviations from this are stored (`rim` in the plan file).
- **Painting, filling and erasing also work on the rim.** What matches the automatic state follows the neighbouring fields again. Places, rivers and ferries cannot be set there.
- **Clearly not a playing field:** no grid, no waves, no coordinates, flat land light grey instead of white, plus a grey line around the playing fields.
- **Rivers extend themselves** by one edge to the frame if they end at the plan edge. At rim water they end; that is where they flow into it.
- **The generator takes sea, lakes and abroad at the rim from the map data.** Hills follow the neighbouring fields, because their selection depends on the whole plan.

## Place symbols and town dots

### Requested by the user on 23.12.2026

- **Places as in the original:** a thick red border that runs around the inside of the whole field, with the number in it. The small hexagon in the middle of the field is gone.
- **Cities that do not take part in the game as red dots** in the middle of the field with the name beside them; can be set by hand, switched on and off when generating.

### Decided independently

- **Inside the border, the field is white**, also on hills: building into a place always costs the same. The terrain only shows as a narrow strip at the field edge, and the status line names it.
- **Special destinations fill the whole field red**, in ink saving mode as a double border.
- **Next to rivers and borders, the border of a place moves inwards,** also next to the pale ones at the map rim, and stays equally thick all round, with a narrow gap; otherwise the red national border would merge with it. The number sits in the middle, inside the border. Ferries end at the border.
- **A town dot is a third kind of place** (`dot`) without a number. Check, numbering and supplement sheet skip it. It may also lie abroad, only not in water. In the list of places, it has its own group.
- **Generator, on by default:** at most one dot per 48 fields (16 on the standard plan), at least two fields away from places and three from other dots. With a home country, domestic and foreign cities alternate, otherwise all of them would be abroad on the map of Germany. Places and numbers stay the same with and without dots.

## Border as a line

### Requested by the user on 23.12.2026

- **The border to abroad is treated and displayed like a river.** The terrain “Ausland” (abroad) looked like a place in the selection, although it is a line that is drawn.

### Decided independently

These sections replace what is said further up about abroad as a terrain.

- **“Grenze” (border) tool, key L,** right after “Fluss” (river) and operated in the same way. “Ausland” is dropped as a terrain, along with key 5.
- **No conditions when drawing:** every piece is allowed, including an open one. Only on water is there still no red line; if a neighbouring field becomes water, the line disappears there, like a river.
- **Meaning:** you cannot build across a border, the network does not cross it. There is no separate area logic: only what border, water and map rim enclose together is cut off. The check then says “liegt hinter einer Grenze” (lies behind a border) if the place would be reachable without borders. A ferry goes past it.
- **Town dots** may lie anywhere on land.
- **At the map rim,** the border can be drawn and erased, unlike a river: the lines from the generator and from old plans continue there and must be changeable. Drawn by hand up to the plan edge, it extends itself to the frame like a river, unless a continuation is already drawn there.
- **River and border on the same edge:** the river stays on the edge, the border lines it on the side that it cuts off: towards the area with fewer places, otherwise towards the smaller one.
- **The eraser** takes only one line per stroke on such an edge, the river first.
- **Filling** does not stop at a border, just as it does not stop at a river. If you want abroad in a different colour, paint it.
- **File format 4** with `borders`. Older plans are converted on opening, including the saved copy in the browser and “Frühere Pläne”: abroad fields become flat land, the visible red edges become borders. If a rim field would otherwise show something different than before, its terrain is stored.
- **Legend:** a “Grenze” line, “nicht überbaubar” (cannot be built across).

## Hills, major rivers and borders by scale

### Requested by the user on 23.12.2026

- **Hills by real elevation** instead of a fixed share: a minimum height in metres, the threshold grows with the scale, flat areas may have no hills at all. About a third is a guideline for the upper end, not a hard limit.
- **Hills by effort for the railway:** hills stand where a line would take considerably more effort. In mountain ranges such as Switzerland, the valleys remain narrow free paths and the ridges between them are closed. Reason: with the pure elevation rule, Switzerland was too easy to play.
- **Major rivers by rank:** zoomed far out only great rivers such as the Rhine, Danube and Elbe, more when closer.
- **Borders less prominent:** thinner and paler as the scale grows. The river takes precedence. The game rules on abroad and special destinations remain.

### Decided independently

- **On river edges, the border remains visible as a narrow edging** and never disappears completely, even far out. It must not be built across; if it were invisible, the rule could not be followed, and the “Grenze” tool would seem to do nothing on a river.
- **What “considerably more effort” means:** what is measured is the lowest way through a field. If it lies further above the surrounding valleys (radius 2 fields) than a railway can manage over one field width at a 3 % gradient, the field is a hill, at the earliest from 80 m and at the latest from 300 m. Fields that stand out from their surroundings as before still count.
- **Passes lie where the effort is smallest.** The highest pass between two small groups closes again as long as together they have at most 15 fields.
- **In pure high mountains, up to half of the land is hills,** for example 49 % in Tyrol at 6 km per field. This is above the guideline of one third; below it, the ridges between the valleys would be open again.
- **The “Hügel” (hills) slider now runs from “keine” (none) to 200 %** like the one for rivers. A share in per cent of the fields no longer fits, because the terrain determines it. 100 % is the agreed rule.
- **From 9 km per field, rivers come from the list, below that from the tiles as before.** The slider shifts the rank by two levels per doubling; if the list is not enough, rivers from the tiles are added.
- **A river in the list that ends up to three fields short of the sea continues to it.** The list stops in wide estuaries, for example on the Elbe and Weser.
- **Intermittent rivers are missing from the list**, otherwise dry desert valleys would be on the map.
- **The hill threshold applies to the whole plan**, calculated from the field width in the middle. For Germany, it differs by about 4 % at the top and bottom edges.

## Live computation for map mode

### Requested by the user on 23.12.2026

- **Nothing may jump when panning.** New places appear only at standstill.
- **The “land before sea” coast and city rivers** apply as accepted in the spike, including known gaps.
- **Borders appear only with a chosen home country,** in the preview as in the finished plan. Reason: without a home country, the lines would disappear on stopping.

### Decided independently

- **A block rather appears later than wrong.** If the margin loaded along with it is not enough for once, the block waits for the missing tile instead of changing afterwards.
- **In map mode, wide rivers are always inland water.** So far the excerpt decides: the Lower Elbe is sea as soon as the North Sea is on the plan, too. It would change colour while panning. The “Generieren” (generate) dialog keeps the old rule.
- **In map mode, the plan searches for places in at most one finer tile level,** the dialog in two. The second one costs 100 to 230 more requests on every stop and yielded at most 4 more places in three sparsely populated areas.
- **The finished plan loads no elevations,** because it takes over the hills of the preview.
- **If the elevation service fails, the preview stays put** and states the reason. Without elevations there would be blocks without hills that change later.
- **Single river edges between two bodies of water are dropped** from 9 km per field in the preview, too, as in the generator.
- **The country per field depends only on the location,** by the same rule in preview and finished plan. Before, the nearest land field in the excerpt counted on coasts, and only the visible part of the field at the map rim; both changed while panning.
- **On coasts and small islands, the nearest country in the world counts.** The country areas omit Heligoland and many skerries. The distance is measured to the outline, not via neighbouring fields, otherwise the result would again depend on the excerpt.
- **At the map rim, too, the whole field counts,** although only part of it is visible. When panned by one field, it becomes a playing field and so keeps its country.
- **The country areas determine the border, not the more precise lines of the map tiles.** This way there is exactly one country per field, and the border is always closed.
- **The rule also applies in the “Generieren” dialog.** Plans without a home country remain unchanged; with a home country, single edges on the map rim change.
- **In map mode, countries with at least one field can be chosen as home.** In the dialog, a tip within the excerpt is enough, as before.
- **Fewer rivers below 9 km per field: the shortest are dropped first, always as a whole.** The dialog distributes a quota over the plan, which would jump while panning. The length of a river depends only on the location.
- **A river that stays takes the one it flows into with it,** even if that one is shorter. Otherwise the tributary would remain without its main river, for example the Pitze without the Inn. So below 100 % nothing newly ends in the void; checked in 19 areas at seven settings.
- **Short connections between two different points on rivers or lakes that stay are kept,** so that the network holds together, up to a length of 48 fields. A ring connects nothing and is dropped, as is a loop back from the same small lake. A side arm that leaves a river and reaches it again stays: if it were dropped, a higher percentage could yield fewer rivers. The sea does not count as a connection, otherwise precisely the smallest coastal rivers would remain.
- **More rivers below 9 km per field: shorter named rivers count, too.** What is there at 100 % stays.
- **From 9 km per field, the slider only shifts the rank of the river list.** On top of that, the dialog adds rivers from the tiles by quota, which again would depend on the excerpt.
- **Place numbers, red dots and special destinations change only the finished plan,** the preview stays put.
- **A number says which blocks are valid.** The page counts it up when discarding, and the worker then sends everything anew. Before, the two kept separate books, and after a change of home country, blocks were missing.

## Map mode

### Requested by the user on 23.12.2026

- **The blue frame stays put, the map moves underneath,** in full screen. Speed and handling should match the spike.
- **Nothing jumps on panning and stopping.** Single coastal fields and small islands below 9 km per field remain excepted.
- **Around the frame lie pale fields, not the real map.** The last plan stays in place until the next one is finished.
- **No national borders** as long as no home country can be chosen.
- **The blue frame pulses only subtly during computation.** The circling stripe stays. Where something new is about to appear, the fields shimmer softly, like placeholders on websites.
- **The source credits take up little space.**

### Decided independently

- **On zooming,** the new blocks fade in over the old ones instead of jumping. The same applies to newly loaded blocks at the edge.
- **The light in the frame is pale blue,** a white one would not be visible on flat land.
- **Of the sources, only the credit for OpenFreeMap is visible,** in its prescribed wording; elevation data, Natural Earth and search are shown by “Alle Quellen” (all sources). In wide windows, the line stands next to the lower card and costs no height.
- **Two workers:** one for the preview, one for the finished plan. Otherwise the picture stutters while places are computed. Both share the tile store and the six request lanes.
- **A note instead of a confirmation prompt** before replacing an edited plan. Applying can be undone, and the old plan is also kept under “Frühere Pläne” (earlier plans).
- **What “edited by hand” means:** the plan differs from what map mode, “Generieren” (generate) or an example delivered. Renaming does not count.
- **Without a geographic reference,** map mode starts at the last visited spot, otherwise over Germany.
- **Title of the applied plan:** the searched place if it is in the frame, otherwise the previous one as long as the old centre is in the frame, otherwise none.
- **The Enter key before the plan is finished** queues applying and carries it out as soon as the plan is there.
- **If the last plan lies beside the frame,** it does not show its pale map rim; it would lie as a strip on real fields.
- **Arrow keys** move by one field, vertically by two rows, so that you land on fields again; with Shift by eight.
- **For search and jumping back,** the map goes to the new spot at once, without a flight.
- **Measurements with key M** in the app, so that frame rate and block time can be measured in your own browser.
- **Rivers and the clipping of the old plan are baked into finished images,** block images are created without a graphics card. Reason: with a graphics card, the frame rate in Tyrol dropped to 20 per second.

## One entry point for real landscape

Implemented on 24.12.2026 according to approved drafts.

- **One way instead of two:** “Echte Landschaft” (real landscape) and “Ausschnitt ändern” (change excerpt) lead to map mode, whose left side column carries all settings. The “Generieren” (generate) dialog is only removed in a separate step.
- **The plan remembers its settings,** without a new format number.

### Decided independently

- **The country list also shows chosen countries outside the frame,** with the addition “nicht im Rahmen” (not in the frame), so that you can deselect them.
- **A plan with a location also opens at its position via “Neuer Plan aus Landschaft” (new plan from landscape),** only with the cursor in the place search.
- **All notes from the generator are below the places,** with their own symbol.
- **The measurements state the time until the plan is finished,** so that it can be re-measured on a computer with a graphics card.

## “Generieren” dialog removed

Implemented on 24.12.2026, after acceptance of the shared entry point. Older entries that mention the dialog describe the state before.

### Decided independently

- **The generator in `geo/generate/` keeps its behaviour,** even where map mode passes in other defaults. Scripts and tests continue to use it.
- **The real map behind the plan** no longer takes input itself; it follows the excerpt of the editor.

## Print formats, portrait and overview map

Implemented on 24.12.2026 according to an approved plan.

- **The field stays 12 mm, the paper determines the number of fields:** A3 32 × 24 and 22 × 34, A2 46 × 34 and 31 × 51, A1 66 × 51 and 46 × 75. The plan file stores no format.
- **15 mm margin on A2 and A1** as a single sheet, 10 mm when printing yourself.
- **A suggestion instead of automation** for portrait. **A finished plan is not rotated.**
- **Overview map only in map mode,** for display only.

### Decided independently

- **On accepting the suggestion, the zoom is fitted anew;** when switching via the buttons, centre and zoom step stay.
- **“Much taller than wide” means a height-to-width ratio of 1.25 or more,** for landscape up to 0.8. With a custom size, there is no suggestion.
- **The suggestion disappears** as soon as the searched place has left the frame.
- **One sentence below the selection** states the number of fields and sheets, also for “Eigene” (custom). It replaces “füllt ein A3-Blatt” (fills an A3 sheet).
- **The overview map shows about 2,500 km in width,** but at least three times the frame, from `countries-110m`.
- **It starts collapsed below a window height of 800 pixels.**
- **The glue edge between sheets stacked one above the other is set upright** in the left sheet margin, because there is no room for a horizontal line there.
- **The command search knows “Neuer Plan A2 hoch” (new plan A2 portrait) and so on,** but shows these entries only when searching.
- **The Germany example** has 31 km per field, so that the whole country is in the frame.

## Print shop PDF

Implemented on 24.12.2026 according to an approved plan.

- **Page in trim size plus bleed,** `TrimBox` and `BleedBox`, only white paper outside, no cut marks. Default 3 mm, 0 to 20 mm.
- **Fixed CMYK values for coated paper,** no conversion. Text and grey lines are pure black without chromatic colours.
- **Coordinates in 2.12 mm (6 pt).** “AA46” and “BW46” fit into the field, also next to river and border.
- **The PDFs for printing yourself stay in RGB and unchanged.**
- **No promise of PDF/X.**

### Decided independently

- **A separate “Beiblatt speichern” (save supplement sheet) button** instead of two files on one click, which a browser may silently swallow.
- **The supplement sheet for the print shop** is A4 with the same bleed as the map, also in CMYK.
- **The dashed line of the preview is the trim edge;** the bleed lies outside it.
- **The files are called** “Titel Druckerei A2.pdf” (title, print shop, A2) and “Titel Druckerei Beiblatt.pdf” (title, print shop, supplement sheet), so that they are not confused with the PDF for printing yourself.
- **The bleed input appears only** when the print shop is selected.
- **Scaled-down versions for printing yourself all stay in the dialog,** including scaled-down A4 for large plans.
- **PNG and SVG stay in screen colours,** even when the print shop is selected.

## Dice in the core

Implemented on 24.12.2026 according to an approved plan.

- **The dice belong to the plan,** not to the generator's settings, because drawn plans have them, too. The default is two d6.
- **Each die gives one digit,** never the sum. The smaller one counts first, which creates a few large regions.
- **Format 5 only with other dice,** all other plans are saved unchanged.
- **Free numbers are a hint,** it remains an error only without any number.
- **Up to N/9 cities get two numbers,** the fixed limit of four is dropped. At most three per place.
- **There are still six special destinations.**

### Decided independently

- **With three dice, the file names all three,** for example `[4, 6, 6]`. The plan provided for a 2 for the halving die; then, after opening, it would no longer be known what is being played with.
- **If the numbers are not enough when redistributing,** cities give up their additional ones first, before a place gets none.
- **“Behalten” (keep) is only suggested if all numbers of the old dice still exist,** even if the plan does not use the dropped ones at all. Without assigned numbers, it is always suggested.
- **If the requested count was at the upper limit,** it moves along when the dice change.
- **A city's three-digit numbers are stacked** in 3.4 mm, and in 2.5 mm for three that are not consecutive.
- **The supplement sheet does not split a region across two columns.** Up to 36 numbers, it has two columns as before.

## Dice panel

Implemented on 24.12.2026 according to an approved plan.

- **One panel for map mode and editor.** “Nummern im Plan” (numbers in the plan) exists only in the editor and only with assigned place numbers.
- **The assessment for the format does not block anything.** From 15 fields per number “passt gut” (fits well), 10 to 15 “wird eng” (gets tight), below that “zu viele” (too many).
- **If you change nothing, no undo step is created.**

### Decided independently

- **The reading aid is that of the supplement sheet,** for example “Der W6 zählt vorn.” (the d6 counts first), followed by the example roll.
- **The example roll is fixed per dice set** and shows the special cases: the 10 as 0, the upper half of the halving die.
- **During computation it says “höchstens N” (at most N),** only afterwards “vergeben von möglich” (assigned of possible).
- **The “Würfel” (dice) row is always in the list of places,** also for empty plans. The command search does not know it.
- **“Behalten” stays visible when switching between two and three digits,** but is disabled and states the reason.

## Version, source code, reports

### Decided independently

- The address of the repository stands in `geo/services.ts` beside the other foreign addresses, so the test for them needs no exception.
- A release is tagged `v<version of package.json>`; the number itself is left to the release process.
- Version, browser, plan size and error text cannot be deselected; they are shown, and the form on GitHub can still be edited before submitting. A wish only carries the version.
- The way out is a plain link, so nothing is asked of GitHub before the click.
- A message with a report stays until closed instead of fading after twelve seconds.
- No report for a service that does not answer, nor for files of the app that did not load for the same reason.
- A failed worker of map mode keeps its message; before, the next report of the other worker overwrote it.

## Releases

Implemented on 24.12.2026 according to an approved plan, switched off until the repository is public.

- **A release is proposed, never published on its own.** That is why release-please was chosen: it collects the changes in a pull request, and merging it is the decision to publish. semantic-release would publish at once.
- **The title of a pull request is the line in the change log,** so a check enforces its form.
- **Building and publishing happen in the same workflow,** because a tag created by a workflow does not start another one. If the checks are red, there is neither a release nor a new version online.
- **The first version is 1.0.0.**

### Decided independently

- **On `main`, the checks run as part of the release workflow,** so that they run once per commit and a release cannot overtake them.
- **Runs on `main` are not cancelled** by a newer commit, otherwise a release could stop halfway.

## Info about towns

Implemented on 25.12.2026 according to an approved plan.

- **Loads without asking.** It starts only on resting or selecting, and can be switched off; the privacy text says who receives what.
- **German Wikipedia, live, nothing stored in the plan.** Generator, plan file and print stay unchanged.
- **The photo is the image of the Wikidata entry,** not the main image of the article, which is mostly a coat of arms, flag or map. Without photographer and license there is no photo.
- **Only in the editor, with “Auswählen” and “Schieben”.** The card would cover the map while drawing, and in map mode the map moves.
- **One place at a time, nothing in advance,** because Wikipedia slows down quick searches.

### Decided independently

- The switch is a checkable entry in the “Datei” menu, the only menu; it also appears in the command search.
- Only movement opens the card; a click, drag or zoom closes it until the pointer moves again.
- Below the photo's credit stands the license of the text, and “Foto” links to the file page on Commons.
- A license link with `http:` or without a scheme is raised to `https:`; a license other than public domain or CC0 without a link means no photo.
- Two rules beyond the plan against wrong articles: no country for a town or dot, and a redirect to another name only if the text names the place. The second costs one of the 160 places of the examples; 156 find an article.
- In the properties, name and text stand above the photo, and the part shrinks and scrolls beside an open list.
- A missing photo does not cost the text; such an answer is not kept, so that the photo is tried again.
- The photo is shown whole, not cropped.

