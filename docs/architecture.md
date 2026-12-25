# Architecture

Interfaces, rules and known weaknesses of the map editor. Why something is the way it is, is in [`decisions.md`](decisions.md); what the tool should be able to do, in [`requirements.md`](requirements.md).

## Terms

The documentation uses these words throughout. Where the code already has a word, it takes precedence.

| German | English | In the code |
| --- | --- | --- |
| Plan | plan | `Plan` |
| Kartenmodus | map mode | `MapMode` |
| Feld | field (hex) | `Field`, `FieldKey` |
| Ort | place | `Place`, kind `town` |
| Stadtpunkt | town dot | kind `dot` |
| Sonderziel | special destination | kind `special` |
| Fähre | ferry | `Ferry` |
| Hügel | hill | `hill` |
| Flachland | flat land | `land` |
| Rahmen | frame | `Frame` |
| Ausschnitt | excerpt | `Excerpt` |
| Beiblatt | supplement sheet | `buildSupplements` |
| Klebekante | glue edge | `glue` |
| Beschnitt | bleed | `bleed` |
| Würfel | dice | `Dice` |

## Principles

- **One drawing path for screen and paper.** `render/scene.ts` turns the plan into shapes in millimetres, `svg.ts` and `pdf.ts` only output them. So the print looks like the editor.
- **The plan is immutable.** Every change is a command and one undo step.
- **`core`, `render` and `geo` know neither Svelte nor the browser** and run in Node. Network requests come from outside via `Services`.
- **No randomness in the generator:** the same data and settings give the same plan.

## Grid (`core/hex.ts`)

- Fields are pointy-top hexagons, odd rows are shifted right by half a field.
- Every field, vertex and edge has exactly one key: field `"col,row"` starting at 0, vertex `"x,y"` on an integer grid, edge `"vertex|vertex"`.
- `fieldCenter`, `vertexPoint` and `edgeMidpoint` give millimetres from the top left corner of the plan, `fieldAt`, `vertexAt` and `edgeAt` convert back.
- `edgeNet` delivers the network of edges, `netPath` the best way on it, `shortestPath` is the general search.

## Plan (`core/plan.ts`)

- **Terrain** is stored row by row in `terrain`, index `row * cols + col`.
- **Rivers** (`rivers`) lie only between two land fields of the plan, never at water and never at the outer rim. A mouth ends at a vertex that touches a water field.
- **Borders** (`borders`) are also a set of edges, on the map rim, too. `landAreas` in `ferries.ts` does not let the route network cross them.
- **Harbours** exist exactly at ferry ends without a place; they appear and disappear automatically.
- **Ferries** with an empty `path` are broken (`brokenFerries`). They heal by themselves as soon as there is a way over water again.
- **Kinds of place:** `town`, `special` and `dot`. Town dots (`dot`) do not take part in the game; whoever computes over `plan.places` filters with `inGame`.
- **Map rim** (`rim.ts`): the cut-off fields are not part of the game. `terrainAt` stays `undefined` outside the plan, so rules, check and ferries do not see the rim. `surfaceAt` delivers its terrain, `Plan.rim` holds only deviations from the automatic state.
- **Relation to the Earth:** every generated plan has `geo` (centre, metres per field) and `sources` (source credits).
- **Settings** (`settings`, optional): hills, rivers, place numbers, red dots, home country (`Country.id`, `null` for none) and kind of special destinations with which the plan was generated. Hand-drawn and older plans have none; the dice do not belong in there.
- **Dice** (`dice`, optional): only set if the game is not played with two d6; always read them via `diceOf(plan)`.

### Dice (`core/dice.ts`)

`Dice` are the numbers of sides in reading order: two or three of 4, 6, 8, 10, smallest first. With three dice, the first counts only half: lower half 1, upper half 2. A d4 with two d6 and three d6 therefore give the same numbers but remain distinguishable in the plan. `diceFromSides` puts the dice into this order.

- Each die gives one digit, a d10 counts 10 as 0. **The number 0 exists** (two d10, “00”), so never test numbers for true or false.
- `townNumbers(dice)` lists all place numbers (between 16 and 200 of them), `regionNumbers(dice)` the same by region.
- `numberLabel(dice, kind, number)` and `placeLabel(dice, place)` are the only spelling, for map, supplement sheet, user interface, check and search.
- Special destinations remain S1–S6 and do not depend on the dice.

### Numbers

- `Place.numbers` is ascending, empty means no number. Places carry at most three dice numbers, special destinations one of S1–S6 (`maxNumbers`, `numbersFor(plan, kind)`).
- `numberOwners(plan, kind)` maps each number to its place. It hides duplicates; to check for them, count via `Place.numbers`.
- `addNumber` takes a taken number away from the other place, `changeNumber` and `removeNumber` change and remove. `updatePlace` changes only name and kind.
- `numberPlaces(places, wanted?, dice?)` numbers by region, `wanted` gives the count per place, without `dice` two d6 apply. A place is never split; if a mix does not fit into regions of 4, 8 or 10, a place gets one number less. If more numbers are wanted than exist, cities give up their additional ones first.
- **Changing dice:** `diceChange(plan, dice)` says beforehand what will happen (`suggested`, `canKeep`, `losing`, `unnumbered`), `changeDice(dice, 'keep' | 'renumber')` does it in one step. If the number of digits changes, only `renumber` works. `settings.numbers` follows (`wishFor`): whoever wanted the upper limit wants the new one, otherwise the count stays as far as it fits.
- **For the user interface:** `diceName`, `numberRange`, `readingNote` (the same reading aid as on the supplement sheet), `exampleRoll` (a fixed example roll per dice set) and `diceFit` (from 15 fields per number it fits, from 10 it gets tight).

### Commands and history

- `editor.run(command)` executes a command. `editor.replace(plan, text)` sets a whole plan, as a single undo step; in doing so, rivers at water are removed, ferries routed and harbours created.

### Check (`core/check.ts`)

`checkPlan(plan)` delivers findings `{ severity, text, target? }`, errors first. `editor.jumpTo(target)` selects the spot and moves it into view.

- **Errors:** no number at all or duplicate numbers, place in water, unreachable place, ferry without a water connection.
- **Warnings:** free numbers, place without number or name, missing special destinations, places directly next to each other, duplicate ferry.

### Formats (`core/formats.ts`)

`FORMATS` lists paper, orientation, columns, rows and margin per format; the first one is the default. `formatOf(cols, rows)` assigns a size, `null` means “Eigene” (custom). `turnedFor` delivers the turned format if a searched area does not fit the frame. The plan file stores no format.

## Plan file (`core/file.ts`)

JSON with a version number, extension `.dampfross.json`. Format 4 is saved, with dice other than two d6 format 5 with `dice`; older versions of the app then say that the file comes from a newer one. `settings` was added without a new number: the field may be missing, `parsePlan` rejects invalid values.

| Format | Change | On opening |
| --- | --- | --- |
| 5 | `"dice":[6,8]`, only with other dice | current |
| 4 | `borders` instead of the terrain “Ausland” (abroad) | current |
| 3 | `"numbers":[25,26]` instead of `"number":25` | is converted (`abroad.ts`) |
| 2 | one number per place | is converted |
| 1 | fields oriented differently | is rejected |

The same conversion applies to the saved copy in the browser and “Frühere Pläne” (earlier plans).

## Drawing and print (`src/render/`)

- **`scene.ts`**: `buildScene(plan, options)`. The red border of a place lies under outlines, rivers and borders, the numbers above. Two-digit ones stand side by side (“25/26”), three-digit ones stacked, three consecutive ones as “222–” above “224”. `borderPen` delivers width and colour of the border per scale, also for the legend.
- **`labels.ts`**: dimensions of the place symbols (`RING`, `DOT_RADIUS`) and position of the names.
- **`sheet.ts`**: `buildCanvas` gives map and strip with title, sources, legend and control bar, `buildImage` the same with a white margin, `buildSupplements` the supplement sheet: up to 36 numbers one page, above that pages with the list of places in three columns (up to 120 per page) and a last one with the rest. With other dice, the top states which one counts first.
- **`tiling.ts`**: `layoutPages` computes number of sheets and scale, `buildPages` the finished pages. Papers are A4 to A1; `paperMargin` gives 10 mm, on A2 and A1 15 mm. `shopPaper` names the smallest paper the plan fits on as one sheet (from A3), `singleSheetBeyondA3` the same only for plans that do not fit on A3; for these, the print shop is preselected in the dialog.
- **Print shop:** `buildShopSheet` gives one page, `buildShopSupplements` one or more, each in trim size plus bleed (`Sheet.bleed`), without cut and glue marks, the map with coordinates in 2.12 mm instead of 1.7 mm (`SHOP_COORDINATE_MM`). `renderPdf` sets `TrimBox` and `BleedBox` for this.
- **`cmyk.ts`**: the only mapping from screen colour to CMYK. `cmykColors(plan, { inkSaving })` goes to `renderPdf` as `cmyk`; a colour without an entry is an error. **Whoever adds or changes a colour in `style.ts` or in a drawing function enters it here.** `cmyk.ts` mixes the two border colours with the same share (`borderShare`) as the screen. Without the option, the PDF stays in RGB.
- **Strip:** from 330 mm width, title, legend and control bar side by side, from 230 mm title beside the control bar with the legend below, otherwise everything stacked.
- **`turned`** on a text shape rotates it by 90°; used for the glue edge between sheets stacked one above the other.
- **`block.ts`**: `blockShapes` and `riverShape` draw a block for map mode with the dimensions from `scene.ts`.
- **`pdf.ts`**: `renderPdf` also runs in Node. `ui/export.ts` loads fonts and PDF library only on export.
- **Dimensions:** field 12.0 mm, scaled down to two A4 sheets 11.3 mm. The control bar always measures 100 mm. `tests/unit/print.test.ts` re-measures.

## Map data (`src/geo/`)

- **`load.ts`** loads what the generator needs. The address of the vector tiles contains a date stamp, so always get it via the TileJSON.
- **`mercator.ts`** converts between world and plan millimetres. `nominalKm` converts the field width to 50° latitude; rules by scale are based on it and do not change on panning.
- **`overview.ts`** turns the arcs of the country areas (`countries-110m`) into an SVG path, split at the date line, and computes window and frame of the overview map.
- **`place-info.ts`** finds the article about a place of a plan with `geo`; the plan only knows name and field, so position and name decide, in this order: the article of exactly that name within two fields (at least 3 km); for special destinations the same article within one plan width; a search for the name nearby, towns and municipalities only (“Heide” becomes “Heide (Holstein)”). A town is never matched with a country (the dot “Luxemburg” is the city), and a redirect to an article of another name counts only if its first sentences name the place. The photo is the image of the Wikidata entry (P18), its credits come from Commons. `place-text.ts` cuts the introduction to two sentences without pronunciation and foreign names, turns HTML into text and admits only `https:` links. Fetching comes from outside as `fetch`, not as `Services`, because status and `Retry-After` matter. One place is asked at a time; answers, including “nothing”, are kept until the app closes, failures are not.
- **`large-rivers.json`** is the river list by rank from Natural Earth, 210 KB packed. It is only loaded from 9 km per field and is created with `node scripts/flussliste.ts <folder>`.
- **`names.ts`** chooses German or Latin names, **`sources.ts`** the source credits, **`search.ts`** queries Photon.

| Purpose | Source |
| --- | --- |
| Waters, rivers, places, ferry lines, background map | OpenFreeMap (OpenStreetMap) |
| Elevations | Terrain Tiles on AWS (Terrarium PNG) |
| Place search | Photon, only on submitting the search |
| Info about a town | German Wikipedia, Wikidata, Commons; only on resting on or selecting a place |
| Country areas | `world-atlas` (Natural Earth), built in |
| Major rivers | Natural Earth, built in |

## Generator (`src/geo/generate/`)

`generatePlan(data, options, given)` delivers `{ plan, stats, notes }`. `stats` and the finished hints in `notes` are not saved.

`options.dice` are the dice of the plan, `options.numbers` at most as many as they provide. Up to N/9 cities get two numbers.

**Order:** water, hills, rivers, borders and rim, ferries, places with special destinations and numbers. Ferries come before places, because islands without a connection get no places.

- **`given`** takes over fixed parts unchanged: `coast`, `hills`, `rivers`. `riversInland` always makes wide rivers inland water. This way, the finished plan matches the preview.
- **Hills** (`hills.ts`): `HillMap` computes on a grid of any size, `hillsOnBoard` applies it to the plan.
- **Rivers** (`rivers.ts`, `corners.ts`): from 9 km per field from the list by rank, below that from the tiles.
- **Abroad:** internally, the generator computes with abroad fields (`Ground`), `withAbroadAsBorders` turns them into borders. Which country a field belongs to is in `Country.fields`; `countriesIn(lands, frame)` fills this by the same rule as the preview, see “Country per field” under [Live computation](#live-computation-srcgeolive).
- **Special destinations without a home country** (`chooseSpecials`) are places outside the plan, at most one longer plan side away.
- **Special destinations with a home country** (`countries.ts`, `places.ts`): `borderFields` collects the border fields per neighbouring country, `mainCities` the most important city, `neighbourSpecials` selects.

## Live computation (`src/geo/live/`)

Computes terrain, rivers and, with a home country, the border for map mode in blocks of 8 × 8 fields. Columns and rows are input everywhere.

| Module | Task |
| --- | --- |
| `grid.ts` | zoom steps (`latticeAt`, `stepFor`), grid of an existing plan (`latticeOfPlan`), blocks, excerpt for the frame (`cornerFor`, `middleOf`, `frameAt`) |
| `lands.ts`, `coast.ts`, `river-net.ts` | landmasses, coast rule, rivers up close |
| `countries.ts` | `CountryMap`: country per field, the same rule for preview and finished plan |
| `river-choice.ts` | `RiverChoice`: which rivers remain below 9 km per field at less than 100 % |
| `list-rivers.ts`, `map-tile.ts`, `measure.ts` | rivers of the list per block, reading tiles, water share and elevations per field |
| `live-map.ts` | `LiveMap`: a block with terrain, hills, rivers and landmasses, with a home country also abroad and border |
| `tile-store.ts` | tile store: at most 6 requests at once, discards waiting ones for a new excerpt. If a request that still belongs to the previous excerpt fails, it does not count as an outage but is retried |
| `preview.ts`, `worker.ts` | control from the centre outwards, messages of the worker; the entry point is `src/ui/live-worker.ts` |
| `plan.ts` | `planBlocks`, `planPart`, `loadPlanData`, `finishPlan`: from preview to finished plan |
| `plan-worker.ts` | computes the finished plan in a second worker; the entry point is `src/ui/plan-worker.ts` |
| `files.ts` | the second worker fetches its files through the tile store of the first (`MessageChannel`) |

**Flow:** `Preview.show({ lattice, from, to, home, hillDensity, riverDensity, version })` delivers blocks, `planPart` cuts the plan out of them, `loadPlanData` and `finishPlan` finish it.

**Nothing jumps on panning.** The grid is anchored to the world, a block depends only on zoom step and location, never on the excerpt. If a rule needs something from further away, the block stays open until the tile is there. It appears later, but never wrong.

**Coast from 9 km per field: land takes precedence over sea.** What is connected over land stays connected. Every piece of land of a quarter field or more gets a field, islands from 0.6 fields. If separate landmasses touch, the weaker field becomes sea. All thresholds are at the top of `coast.ts`.

**Country per field** (`CountryMap`): the country with the largest share of the field counts, measured at about 320 points that lie the same in every field. Where the country areas only know sea, on coasts and small islands, the nearest country in the world counts. Both depend only on the location, not on the block or the excerpt. Whether the field is land at all is still decided by coast and tiles.

- `measured(field)`: measured country or `null` in the sea.
- `at(field)`: the country the field belongs to as soon as it is land.

**Home country:** `home` is everywhere a list of `Country.id`, `null` means: no abroad, no border. `LiveMap` keeps blocks without a home country and derives abroad, border and hills from them, so a change costs only 1 to 3 ms per block.

| In `Block` | Content |
| --- | --- |
| `borders` | border between home and abroad, the same edges as in the finished plan; never at water, empty without a home country |
| `abroad` | per field, whether it is land abroad; `null` without a home country |
| `terrain` | abroad `land` instead of `hill` |
| `hills` | hills regardless of abroad, for the finished plan |

**Changing settings and querying countries:**

| Where | Interface |
| --- | --- |
| User interface | `session.change({ hillDensity: 0.5 })` takes any selection from `GenerateOptions`, `session.options` reads it. `session.home = ['756']` or `null` is the short form for the home country. `current` only fits again once the new plan is there |
| Countries | `await session.countries()` lists `{ id, name }` of the countries under the frame, sorted in German order, `null` on an error. For this, the worker answers `countries` with `id` and `area` |
| Preview worker | `home`, `hillDensity`, `riverDensity` and `version` in `show`; if not given, 100 % applies |
| Plan worker | `options` in the job `plan`, complete `GenerateOptions` |

- **Preview:** only `home`, `hillDensity` and `riverDensity` discard the blocks. Place numbers, red dots and special destinations change only the finished plan.
- **`version`:** the page counts up as soon as it discards blocks. The worker then sends all of them anew, including those of other zoom steps, and the page ignores messages with an old number. Whoever discards blocks without counting up waits in vain for new ones.
- **Fast dragging does not pile up:** `change` does not compute itself. The order is placed with the state at the next screen frame, outdated ones expire. In a test, 60 changes led to a single plan.

**Rivers below 9 km per field:** in cities, a river often changes its name. `river-net.ts` connects the pieces, closes short gaps and carries main rivers on through water areas, so that cities remain recognisable.

**Sliders for hills and rivers** (0 to 200 %, in the code 0 to 2). Preview and finished plan compute the same, because the plan takes over the blocks. At 100 %, everything stays as it was without a slider.

| What | Rule |
| --- | --- |
| Hills | `HillMap` with `hillDensity`, as in `generatePlan`; at 0 % no elevation tiles |
| Rivers from 9 km per field | `shiftedRank` in `rivers.ts` shifts the rank, together with `layRivers`. Unlike in `generatePlan`, no rivers from the tiles are added |
| Rivers below that, under 100 % | `RiverChoice`: of the network at 100 %, whole rivers of a minimum length or more remain, at 50 % about 24 fields, plus every river that a remaining one flows into. Shorter ones remain as a connection of at most 48 fields between two different points on remaining rivers or lakes; rings and the sea do not count |
| Rivers below that, over 100 % | shorter named rivers count, too, at 200 % from just over 2 instead of 9 fields. The network at 100 % is the given (`given`) and loses no edge |

`LiveMap.setDensity` only forgets what depends on the changed density.

**Notes on usage:**

- `borderShape` (`render/block.ts`) draws the border of a block with the line and colour from `borderPen`; if it lies on a river, it moves to the side that `Block.abroad` names.
- Countries with at least one field are available for selection. A home country outside the frame is allowed: then everything is abroad, and the plan gets no places.
- `loadPlanData` loads no elevations. Nevertheless, pass `elevation: true` in `planSources`, because the hills come from them.
- The message `state` names the reason for an error in `error`, the open blocks in `missing`.
- The message `block` names the computing time in `ms`, `null` for a block from the cache.

## Map mode (`src/ui/`)

Full screen over the editor: the blue frame stays put, the map moves underneath. It is the way to plans from real landscape: `Shell.openMap({ place?, search? })` leads into it from start view, bar, menu, keys (K and G) and command search.

Size and settings come from the open plan, otherwise 32 × 24 and `DEFAULT_OPTIONS`. Only “Ausschnitt ändern” (change excerpt) keeps the dice, a new plan has two d6; the “Ortsnummern” (place numbers) slider goes up to their upper limit. They are changed via the dice panel and take effect like any other setting. Above the slider, the assigned count is shown only if the finished plan matches frame and side column (`Settled.options`), otherwise the target (“höchstens 50”, at most 50). A plan with a location says “Ausschnitt ändern”, otherwise “Aus echter Landschaft” (from real landscape). An older plan with borders without `settings` gets the country under the centre as its home country. If nothing has changed, “Übernehmen” (apply) replaces nothing.

| Module | Task |
| --- | --- |
| `MapMode.svelte` | user interface, gestures, keyboard, search, applying, source credits, measurements |
| `MapSettings.svelte` | left side column: size, sliders, dice, place numbers, home country, special destinations, notes |
| `DiceDialog.svelte` | dice panel for map mode and editor; “Nummern im Plan” (numbers in the plan) only if a plan is passed in and carries numbers |
| `DiceRow.svelte`, `DiceFaces.svelte` | “Würfel” (dice) row with “Ändern” (change) in the side column and the list of places |
| `SizeChoice.svelte` | format or custom columns and rows with a sentence on the number of fields and sheets (`sheetCount`), also for “Neuer Plan” (new plan) |
| `Overview.svelte` | overview map below the side column, under 15 km per field; geometry in `geo/overview.ts` |
| `map-camera.ts` | `MapCamera`: panning, momentum, zoom in steps, snapping to whole fields, conversion between screen, grid and plan. No browser, time comes from outside |
| `wheel.ts` | telling mouse wheel, swiping and pinching apart, also for the editor's drawing area |
| `map-session.svelte.ts` | `MapSession` connects camera, both workers and drawing area and orders the plan when the map is at rest |
| `map-layers.ts`, `paint.ts` | caching blocks including rivers as images and drawing them |
| `plan-worker.ts` | draws the finished plan without place numbers, once with and once without the map rim |
| `map-measure.ts` | frame rate and time per block, measurement run over Hamburg, Switzerland and Tyrol |
| `hand-work.ts` | detects whether the plan has been worked on by hand |

**Format suggestion.** After a search, the side column offers the turned format as long as the place is in the frame. Accepting it sets the size and flies to the hit anew.

**Changing settings.** Sliders wait 0.15 s, then the blocks expire (`BlockLayers.expire`): the old picture stays until the new one is computed. A new size keeps centre and zoom step.

**The frame stays put.** `fitFrame` calculates with the height of top bar and footer bar, so both keep the same height during a session: scale and message together have two lines, an error message gets both, and the source credit in the bar is a fixed short line.

**Zoom steps.** Fixed steps from 213 to 0.15 km per field. If a plan has its own scale, its grid replaces the nearest step (`excerptOfFrame`). So it opens congruently, and applying without moving does not change the excerpt.

**Valid plan.** `MapSession.current` returns the finished plan only if the camera is at rest and it matches excerpt and settings. Whoever applies asks `current` and not `status`, which lags one frame behind the movement.

**Applying** is a single undo step (`editor.replace`). `editor.markPristine` keeps a checksum of the plan file without title in `localStorage`; the examples set it, too. If the plan differs from it and is not empty, map mode warns before replacing.

**Only finished images while panning.** Per screen frame, images are moved; many strokes and clipping along the field edges happen beforehand and only once. The browser draws block images without a graphics card (`willReadFrequently`), because with one, the work only reports back later and the time limit per frame would not apply.

**Display while computing.** New block images fade in, which also softly covers a change of zoom step; the old plan goes as a cross-fade. Where blocks are still missing, a pale field grid lies under a wandering light, and it runs in blue over the fields in the frame until the plan is finished. The frame only breathes quietly. With “reduce motion” set in the system, everything stands still. Gradients fill only the strip where the light currently is, otherwise they cost frame rate.

**Sources.** At the bottom right there is only the credit for OpenFreeMap, everything else is opened by “Alle Quellen” (all sources). The list is in the document even when closed.

**Measurements:** key M in map mode. “Messlauf starten” (start measurement run) drives the same route in three areas with fresh workers. The report states frame rate, time of the page per frame and computing time per block. “Bis zum fertigen Plan” (until the plan is finished) counts from letting go or from the last change until the finished plan.

## User interface (`src/ui/`)

- **`editor.svelte.ts`** holds the state, `App.svelte` keyboard shortcuts and dialogs (`dialog`), `layouts/Lotse.svelte` the layout. New dialog: follow the pattern of `NewPlanDialog.svelte`.
- **Dice panel:** in the editor a dialog of `App.svelte` (`Shell.openDice`), so that its keyboard shortcuts rest; in map mode it lies beside its `<dialog>`, so that keys do not move the map. Buttons at their limit carry `aria-disabled` instead of `disabled`, otherwise focus would be lost. Close only via `Dialog.close()`, then focus returns.
- **`tools.ts`** and **`preview.ts`**: add new tools in both places. `previewPoint` and `previewField` say what a click would hit, `nextStep` delivers the text for the next step.
- **`pointer.ts`**: river and border share drawing, preview and eraser (`LINES`). `eraseTarget` decides for eraser and preview together.
- **`tokens.css`** contains all colours, font sizes and spacings, `app.css` the shared shapes. Components use only these values.
- **`storage.ts`** keeps saving in the browser. Displaced plans are under “Frühere Pläne” (earlier plans), at most ten. When the page is closed, the app writes to `localStorage`, because IndexedDB no longer finishes then.
- **Start view** only without a saved copy. An unreadable saved copy leads to a message.

- **Place info:** `place-info.svelte.ts` holds the switch (`localStorage`, `dampfross.ortsinfo`) and the one source of answers; names from the network go to `reporting.remember`. `PlaceArticle.svelte` shows one answer, `PlaceCard.svelte` is the card at the pointer, `PlacePanel.svelte` the same in the properties. The card opens only on movement (not after a click, drag or zoom), only with “Auswählen” and “Schieben”, and takes `Esc` before the app does. The photo is loaded with `crossorigin="anonymous"`, so without cookies.

## About page, licenses, services

- **Name:** `APP_NAME` and `APP_SUBTITLE` in `core/app-name.ts`; `index.html` repeats them. Files (`.dampfross.json`), the internal format and the names of the saved copy in the browser (`aktueller-plan`, `dampfross-ungesichert`, `dampfross.fertiger-plan`) keep the old name, so that existing plans still open. On the printed plan, “Dampfross-Spielplan” names the game.
- **Page “Über, Quellen, Datenschutz”** (`ui/AboutDialog.svelte`): lies on top of whatever is open. Reachable from help, start view, map mode and `?seite=ueber`. Its privacy text names only what the providers or the app's behaviour bear out; whoever adds a service or changes when it is asked updates it.
- **Operator** (`ui/operator.ts`): `VITE_CONTACT_NAME`, `VITE_CONTACT_EMAIL`, `VITE_IMPRINT_ADDRESS` at build time. No details in the repository.
- **Version** (`ui/version.ts`): the number only stands in `package.json`; `scripts/version.ts` hands it and the commit to the build (`__APP_VERSION__`, `__APP_COMMIT__`). Without Git, or in an unpacked archive, the commit is empty. Only `VITE_RELEASE=1` makes a release: number, link to the changes and to the source at tag `v<version>`; otherwise “Entwicklungsstand” and the source at the commit.
- **Reports** (`ui/report.ts`, `ui/ReportDialog.svelte`): the window lists what goes along, and only its link asks GitHub for anything. The field names are the `id`s of the forms in `.github/ISSUE_TEMPLATE/`. Error texts only leave through `redact` (`core/redact.ts`), which removes addresses, quoted text, file names, coordinates, long codes and every word that is, contains or starts like a word of a title, place name, file name or search word. It rather removes too much. Whoever adds a source of such names calls `reporting.remember`.
- **Which errors offer a report:** faults of the app, not silent services. A message of the editor offers it if `notify` got a `detail`, and then stays until closed; the plan worker sends `detail` only for errors other than `GeoLoadError`; a preview error counts as a fault only if no download failed.
- **Services** (`geo/services.ts`): every address of a foreign host, the address of the repository and the message per service; a test rejects addresses elsewhere in `src/`. Starting, drawing, opening a file and printing ask none of them, nor does resting on a town while the place info is off (`tests/e2e/network.test.ts`). The hosts of photos come with the answers of Commons.
- **Licenses** (`scripts/licenses.ts`): at build time, the packages behind the modules and assets of page and workers, plus those named in source maps of prebuilt modules, go with their license texts into `dist/licenses.json`. `licenses/<package>.txt` supplies a missing text (`/` written as `__`). `licenses/inlined.json` lists by hand what `@pdf-lib/fontkit` carries inside without a source map, with the texts in `licenses/fontkit/`; **check it when that package changes.** The development server lists the dependencies of `package.json` instead. `tests/unit/licenses.test.ts` builds the app and turns red if a text is missing.

## Tests and scripts

Single test: `npm run test -- tests/unit/app.test.ts` or `npm run test:e2e -- start`. Imports of TypeScript files carry the extension `.ts`.

- **Browser tests:** `startApp()` in `tests/e2e/helper.ts` starts development server and Chromium, `errors` collects console errors, and Wikimedia answers with nothing unless a test routes over it; stored answers are in `tests/fixtures/wikimedia.json`. `startMapApp()` in `map-mode-helper.ts` answers the map services from stored data and can let individual ones fail. `tests/e2e/map.ts` converts plan dimensions into screen points and reads the saved plan. Screenshots end up in `tests/e2e/screenshots/`.
- **On GitHub**, every pull request and `main` run the same checks as `npm run verify` (`.github/workflows/verify.yml`, on `main` called by `main.yml`), without the real map services. There, `CHROMIUM_PATH` names the browser, `E2E_WORKERS` sets the number of simultaneous browsers and `E2E_SLOWDOWN` stretches all time limits by that factor; the defaults are `/usr/bin/chromium`, 4 and 1. Every time limit of its own in a browser test goes through `patient(ms)` from `helper.ts`, otherwise it is too tight on GitHub. Actions are pinned to a commit hash. Whoever updates one changes hash and comment.
- **Releases** (`.github/workflows/main.yml`): after green checks on `main`, [release-please](https://github.com/googleapis/release-please) keeps a pull request with the next version up to date; merging it creates tag and release, and the same run builds that tag and puts it on GitHub Pages. Only with the repository variable `RELEASE_ENABLED` and only in `tobikrs/hexrailmap-editor`. `release-please-config.json` holds the settings, `.release-please-manifest.json` the last version; release-please writes the latter, together with `CHANGELOG.md` and the version in `package.json`. `title.yml` checks the titles of pull requests. How to publish: [“Releases”](../README.md#releases).
- **WebGL without a graphics card** needs the switches in `CHROMIUM_ARGS`.
- **`beispiel-format2` to `beispiel-format5`** in `tests/fixtures/` are kept plan files, one per format. Do not regenerate them. A new format needs a file of its own, otherwise `tests/unit/saved-plans.test.ts` turns red.
- **Stored map data** in `tests/fixtures/` is at most 10 MB in total.

| Command | Purpose |
| --- | --- |
| `node scripts/referenz.ts` | reference plans next to the real map in `referenz/`, plus key figures; also `lat,lon,metresPerField[,cols,rows]`, `--zahlen`, `--neu` |
| `node scripts/vorschau.ts` | live computation in six areas: time per block, deviations, picture next to the finished plan; also `lat,lon,kmPerField[,cols,rows]`, `--zahlen`, `--heimat=Schweiz[,Italien]`, `--huegel=50` and `--fluesse=200` in per cent |
| `node scripts/testkacheln.ts` | rebuild stored map data, with `--vorschau [area]` only that of the live computation |
| `node scripts/beispielplan.ts` | regenerate the shared test plan |
| `node scripts/beispiele.ts` | regenerate example plans and PDFs, necessary after changes to the map style |

## Known weaknesses

### Editor

- An existing plan cannot be enlarged or cropped.
- The editor's drawing area cannot be operated with the keyboard, everything else can.
- Two windows share one saved copy, the plan changed last wins, with a message.
- On very large plans, painting reacts sluggishly: per mouse move about 0.05 s on the standard plan, 0.44 s on 120 × 80 fields (Chromium without a graphics card).
- If a border in the playing field is erased, its pale pieces on the map rim remain.
- The findings of the check are not marked on the map.
- Not tested: touch devices, screen readers, browsers other than Chromium. Two-finger zoom is missing.

- The list of code inside `@pdf-lib/fontkit` (`licenses/inlined.json`) was compiled by reading its bundle and is not checked by a test.
- `redact` only knows the names that the app has met. A fault of the generator could quote a name from the map data that no plan carries yet; unquoted, it would stay in the report.

### Place info

- Equal names in small areas can lead to the wrong article; position and type of place narrow it down but cannot rule it out. Texts and photos come live and are not checked beforehand.
- A place renamed or moved by hand is looked up anew by what it then says.
- Pronunciation and foreign names are recognised by a list of signs and languages; an unusual one stays in brackets.
- Without a mouse, the info is only in the properties of the selected place.

### Print

- A test print on paper is outstanding, also one from a print shop. The CMYK values have not been checked in print, the preview in the dialog shows the screen colours.
- The print shop PDF is not PDF/X: no output profile and no overprint settings.
- In the print shop PDF, source lines (from about 5.7 pt, smaller for very long ones) and the legend's explanations (5.95 pt) are smaller than 6 pt.
- On A3, the map is only about 12 mm from the trim edge (margin 10 mm), some print shops require 15 mm.
- With 120 × 80 fields, the print dialog takes about 10 s to open (Chromium without a graphics card), because the preview draws all sheets.
- The number of sheets below the size selection is computed with the legend of an empty plan. With custom sizes close to a sheet limit, a full plan may need one sheet more.
- The font covers Latin, Greek and Cyrillic. Anything else appears as boxes in the PDF.
- Cut edges can run through place names.
- PNG files contain no information on print size. The PDF is meant for printing.

### Generator

- The app depends on free services without any guarantee: OpenFreeMap, elevation tiles on AWS, Photon.
- At most 8 ferries per plan. In island areas, small islands remain without place and ferry.
- Narrow lakes deliberately get a field that they do not fill by half. In Switzerland, therefore, only 50 % of the water fields match the real area.
- The importance of a city comes from the rank in the map data, not from population figures.
- Capitals in the excerpt count, too, even in a country not meant. Whoever means only one country marks off abroad.
- If only a small country is home, there is not enough room for 36 numbers and six special destinations. Map mode and check report this.
- In disputed areas, the assignment follows the country areas of Natural Earth. With Israel as home, Jerusalem therefore stands for the Palestinian territories. Rename it by hand or choose “Nachbarländer selbst” (neighbouring countries themselves).
- Some names remain in a foreign language if OpenStreetMap knows no German one.
- Searched places that lie on the date line (such as Taveuni) are reported by Photon with the width of the whole world. Map mode shows them much too far out; zoom in by hand afterwards.
- At the plan edge, the hill rule only knows the terrain in the plan. Rivers of the list follow the nearest field vertex and look somewhat angular.

### Live computation

- Below 9 km per field, the finished plan smooths the coast according to the excerpt. So on stopping, usually up to 2.6 % of the fields change, in skerry areas 3 to 11 %, plus single river edges at water.
- A block takes a median of 2 to 11 ms, longest in high mountains, there about 12 ms at 200 % rivers. Single coastal blocks take up to about 100 ms.
- Below 100 % rivers, a block up close takes longer, because the length of rivers counts beyond the excerpt: for 25 blocks, about 55 river networks arise at Lyon and Warsaw. For the blocks under the plan alone, at 50 % the median is 12 to 13 ms (Lyon), 8 to 10 ms (Warsaw) and 17 to 18 ms (Tyrol) instead of 6 to 9 ms, single ones up to about 135 ms. With one block of margin all round, this spreads to 5 to 6 ms. It only slows the worker, not the picture.
- On these coastal fields, with a home country, single border edges also differ, in the samples at most 6 per plan. From 9 km per field, all match.
- More than 100 % rivers changes little where the data have nothing more to give: between 9 and 16 km per field nothing at all, around Hamburg, Berlin and Lübeck hardly anything.
- Less than 100 % hardly thins out canal areas such as Berlin and Holland, because there almost every piece connects two others. Where there are only short rivers, conversely almost none remains, for example around Copenhagen.
- A river only counts as one as far as its pieces are connected in the data. The Weser below Bremen therefore counts as a separate river of about 20 fields and is missing at 50 % on the plan of the North Sea coast.
- Below 100 % rivers, the preview loads more tiles up close, because it follows rivers further: on the North Sea 107 instead of 85 files, in Tyrol 118 instead of 57.
- Between two settings above 100 %, up to 8 river edges can swap places, and single hills turn into passes when raising. The number of hills and river edges never decreases.
- In sparsely populated areas, some numbers remain free, because the place search loads at most one finer tile level.
- Wide canals that appear in the tiles only as areas are missing, such as the North Sea Canal west of Amsterdam.

### Map mode

- The preview shows places without numbers. The numbers only appear in the applied plan.
- Until the finished plan, measured without a graphics card with the real services at 37 km per field (Chromium, drawing area in main memory):

  | Fields | First opening | After panning |
  | --- | --- | --- |
  | 32 × 24 | 7 s | 3 s |
  | 46 × 34 | 8 s | 3 s |
  | 66 × 51 | 10 to 12 s | 4 s |

  With an emulated graphics card as in the browser tests, it is 11, 17 and 35 s, because the plan image is then only rasterised, and very slowly, when sent from the worker. The time until the finished plan has not been measured with a real graphics card.
- No touch gestures. `Ctrl` + mouse wheel counts like a two-finger pinch.
- With a graphics card, it is 60 frames per second, also in high mountains and with 46 × 34 and 66 × 51 fields. A block takes a median of (window 1536 × 779):

  | Fields | Hamburg | Switzerland | Tyrol |
  | --- | --- | --- | --- |
  | 46 × 34 | 3 ms | 4 ms | 8 ms |
  | 66 × 51 | 3 ms | 3 ms | 7 ms |

  With an emulated graphics card, as in the browser tests, the rate stays at 20 at most.
