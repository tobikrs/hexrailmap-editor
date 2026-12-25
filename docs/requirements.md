# Map Editor Requirements

Taken from the original description of the idea (December 2026), extended by the points decided since. This is not an implementation plan.

## Editor (first step)

- A hexagonal grid whose fields (tiles) can be edited.
- Fields get the different surface types (terrain): flat land, hill, sea, lake.
- Rivers can be drawn on the **edges** between fields.
- Fields are pointy-top hexagons, and the map style uses straight lines like the original board.
- Maps in landscape and portrait for A3, A2 and A1, plus custom sizes. A field is always 12 mm wide.
- Places carry dice numbers, large cities two or three of them; there are also special destinations S1–S6 and ferries.
- The dice belong to the plan: the default is two d6 (11–66), and two or three of d4, d6, d8 and d10 are possible. Each die gives one digit, the sum never counts. A panel in map mode and in the editor sets them and shows beforehand what follows; format and dice never change each other on their own.
- Further cities can be shown as red dots with names. They do not take part in the game; you can deselect them when generating.
- The cut-off fields at the map rim show pale terrain up to the frame and are not part of the game.
- A playability check names obstacles to playing and jumps to the spot.

## Generator from real geography

- You can enter a place on Earth.
- A real map is shown in the background.
- From it, a game plan is generated automatically that translates mountains, rivers, water, land and outlines into the hex grid and the game elements.
- The result should look like a map that fits the grid and the elements of the game.
- Ideally, you can edit the generated plan afterwards. It does not have to be finished, but should provide much of the basic structure.
- Countries outside the playing area can be marked off as abroad when generating; in the plan, a border stands for this.

## Info about towns

- Resting the pointer on a real town in the editor shows a small card: photo, name, two sentences, a link to Wikipedia, photographer and license. The selected place shows the same beside the plan.
- The card does not ask before loading; it can be switched off. Drawing tools show none, and map mode shows none.
- Without a matching article or network nothing appears. No photo without photographer and license.
- Plan file and print stay as they are.

## Zoom

- Zoom in and out.
- A detailed excerpt, such as a single city, should also make an interesting playing field at this level.

## Export and print

Absolutely essential: what you edit must be exportable and print well.

- Printing on DIN A3, larger plans as one A2 or A1 sheet.
- Alternatively, printing on several DIN A4 pages that you glue together.
- When printed, fields measure 12 mm from edge to edge.
- On request, a supplement sheet with the list of places by dice number, legend and building costs.

## Borders

Added on 23.12.2026; before that, abroad was a terrain.

- The border to abroad is a line that is drawn and displayed on the edges like a river. As a terrain, abroad looked like a city in the selection.
- A line does not have to meet any conditions to count as a border.
