import { addFerry, addPlace, setRivers } from '../core/commands.ts';
import {
  boardSize,
  DEFAULT_COLS,
  DEFAULT_ROWS,
  edgeBetween,
  edgeNet,
  fieldVertices,
  netPath,
  type VertexKey,
} from '../core/hex.ts';
import { createPlan, isWater, terrainAt, type Plan, type Terrain } from '../core/plan.ts';
import { buildScene } from '../render/scene.ts';
import { shapesToSvg } from '../render/svg.ts';

const COLS = 7;
const ROWS = 5;
const SIGNS: Record<string, Terrain> = { '.': 'land', '^': 'hill', '~': 'sea', o: 'lake' };

/** Kleiner Plan aus einer Textskizze, gezeichnet wie die echten. */
const sketch = (rows: string): Plan => ({
  ...createPlan(COLS, ROWS),
  terrain: [...rows.replaceAll(/\s/g, '')].map((sign) => SIGNS[sign] ?? 'land'),
});

/** Fluss entlang der Kanten von der Quelle bis zur Mündung. */
function withRiver(plan: Plan, from: VertexKey, to: VertexKey): Plan {
  const net = edgeNet(COLS, ROWS, (a, b) =>
    [a, b].every((f) => !isWater(terrainAt(plan, f.col, f.row))),
  );
  const path = netPath(net, from, to) ?? [];
  return setRivers(path.slice(1).map((v, i) => edgeBetween(path[i]!, v)), true).apply(plan);
}

const landscape = () =>
  withRiver(
    sketch('~~~.... ~~..... ~...^.. ...^^^. ..^^^^^'),
    fieldVertices(5, 3)[0]!,
    fieldVertices(1, 1)[2]!,
  );

const coast = () => sketch('~~..... ~~..^^. ~~...^^ ~~~.... ~~~~...');

/** Der blaue Rahmen des Kartenmodus, über die Skizze gelegt. */
const FRAME = (() => {
  const { width, height } = boardSize(COLS, ROWS);
  const box = `x="${width * 0.18}" y="${height * 0.14}" width="${width * 0.64}" height="${height * 0.72}"`;
  return `<rect ${box} fill="none" stroke="#fff" stroke-width="2.6"/><rect ${box} fill="none" stroke="#1668c5" stroke-width="1.2"/>`;
})();

const example = () =>
  [
    addPlace('1,1', 'town', 'Emden'),
    addPlace('4,3', 'town', 'Celle'),
    addPlace('5,1', 'special', 'Kiel'),
    addFerry('1,1', '5,1'),
  ].reduce((plan, command) => command.apply(plan), sketch('.~~~~.. ..~~~.. ...~... .^..... ^^^....'));

/** Größe der Skizzen in Millimetern. */
export const SKETCH = boardSize(COLS, ROWS);

export interface Choice {
  id: 'blank' | 'map' | 'generate' | 'example';
  title: string;
  text: string;
  /** Skizze als SVG-Inhalt in Millimetern. */
  drawing: string;
}

/** Die Anfänge, die jede Startansicht anbietet. */
export const startChoices = (): Choice[] => [
  {
    id: 'blank',
    title: 'Leerer Plan',
    text: `${DEFAULT_COLS} × ${DEFAULT_ROWS} Felder, füllt ein A3-Blatt.`,
    drawing: shapesToSvg(buildScene(sketch(''.padEnd(COLS * ROWS, '.')))),
  },
  {
    id: 'map',
    title: 'Karte verschieben',
    text: 'Den Rahmen über die Landkarte legen und übernehmen.',
    drawing: shapesToSvg(buildScene(coast())) + FRAME,
  },
  {
    id: 'generate',
    title: 'Aus echter Landschaft',
    text: 'Ort suchen, Ausschnitt wählen, fertig ist der Plan.',
    drawing: shapesToSvg(buildScene(landscape())),
  },
  {
    id: 'example',
    title: 'Beispiel öffnen',
    text: 'Deutschland, Nordseeküste oder Schweiz.',
    drawing: shapesToSvg(buildScene(example())),
  },
];
