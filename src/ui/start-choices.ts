import { addFerry, addPlace, setRivers } from '../core/commands.ts';
import {
  boardSize,
  edgeBetween,
  edgeNet,
  fieldVertices,
  netPath,
  type VertexKey,
} from '../core/hex.ts';
import { FORMATS, formatName } from '../core/formats.ts';
import { createPlan, isWater, terrainAt, type Plan, type Terrain } from '../core/plan.ts';
import { buildScene } from '../render/scene.ts';
import { shapesToSvg } from '../render/svg.ts';

const COLS = 7;
const ROWS = 5;
const SIGNS: Record<string, Terrain> = { '.': 'land', '^': 'hill', '~': 'sea', o: 'lake' };

/** Small plan from a text sketch, drawn like the real ones. */
const sketch = (rows: string): Plan => ({
  ...createPlan(COLS, ROWS),
  terrain: [...rows.replaceAll(/\s/g, '')].map((sign) => SIGNS[sign] ?? 'land'),
});

/** River along the edges from source to mouth. */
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

/** The blue frame of map mode, laid over the sketch. */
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

/** Size of the sketches in millimetres. */
export const SKETCH = boardSize(COLS, ROWS);

export interface Choice {
  id: 'map' | 'blank' | 'example';
  title: string;
  text: string;
  /** Sketch as SVG content in millimetres. */
  drawing: string;
}

/** The beginnings that every start view offers. */
export const startChoices = (): Choice[] => [
  {
    id: 'map',
    title: 'Plan aus echter Landschaft',
    text: 'Ort suchen, den Rahmen darüberlegen, fertig ist der Plan.',
    drawing: shapesToSvg(buildScene(landscape())) + FRAME,
  },
  {
    id: 'blank',
    title: 'Leerer Plan',
    text: `${formatName(FORMATS[0]!)}: ${FORMATS[0]!.cols} × ${FORMATS[0]!.rows} Felder. Auch A2, A1 und Hochformat.`,
    drawing: shapesToSvg(buildScene(sketch(''.padEnd(COLS * ROWS, '.')))),
  },
  {
    id: 'example',
    title: 'Beispiel öffnen',
    text: 'Deutschland, Nordseeküste oder Schweiz.',
    drawing: shapesToSvg(buildScene(example())),
  },
];
