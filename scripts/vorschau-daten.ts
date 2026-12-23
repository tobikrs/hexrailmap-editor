// Vorschau und fertiger Plan in Node, für Skripte und Tests.
import { readFileSync } from 'node:fs';
import { boardSize, edgeMidpoint, fieldEdge, inBoard, neighbors, type EdgeKey, type Field } from '../src/core/hex.ts';
import { inRim } from '../src/core/rim.ts';
import { countryName, type WorldAtlas } from '../src/geo/borders.ts';
import type { Services } from '../src/geo/load.ts';
import { blockKey, blockOf, fieldUnder, type BlockId, type BlockRange, type Lattice } from '../src/geo/live/grid.ts';
import { readLands, type Lands } from '../src/geo/live/lands.ts';
import type { Block } from '../src/geo/live/live-map.ts';
import { planBlocks, planPart, type PlanPart } from '../src/geo/live/plan.ts';
import { Preview, type LiveMessage, type View } from '../src/geo/live/preview.ts';

const worldAtlas = JSON.parse(
  readFileSync(new URL('../node_modules/world-atlas/countries-10m.json', import.meta.url), 'utf8'),
) as WorldAtlas;

let lands: Lands | null = null;
export const allLands = (): Lands => (lands ??= readLands(worldAtlas));

/** Heimatland und Mengen; ohne Angabe wie im Kartenmodus beim Öffnen. */
export type Settings = Pick<View, 'home' | 'hillDensity' | 'riverDensity'>;

type State = Extract<LiveMessage, { type: 'state' }>;

/** Rechnet alle Blöcke eines Ausschnitts über denselben Weg wie der Worker. Wirft, wenn Kacheln ausbleiben. */
export function previewBlocks(
  lattice: Lattice,
  range: BlockRange,
  services: Services,
  settings: Settings = {},
): Promise<{ blocks: Map<string, Block>; state: State }> {
  return new Promise((resolve, reject) => {
    const blocks = new Map<string, Block>();
    const preview = new Preview({
      services,
      lands: async () => allLands(),
      send(message) {
        if (message.type === 'block') blocks.set(blockKey(message.block), message.block);
        else if (message.error) reject(new Error(message.error));
        else if (message.missing === 0) resolve({ blocks, state: message });
      },
    });
    preview.show({ lattice, ...range, ...settings });
  });
}

/** Der Teil der Vorschau unter einem Plan. */
export async function partOf(
  lattice: Lattice,
  corner: Field,
  cols: number,
  rows: number,
  services: Services,
  settings: Settings = {},
): Promise<{ part: PlanPart; blocks: Map<string, Block>; state: State }> {
  const { blocks, state } = await previewBlocks(lattice, planBlocks(corner, cols, rows), services, settings);
  const blockAt = (id: BlockId) => blocks.get(blockKey(id));
  return { part: planPart(lattice, corner, cols, rows, blockAt)!, blocks, state };
}

/** Kennung eines Landes nach seinem deutschen Namen. */
export function countryId(name: string): string {
  const country = allLands().countries.find((c) => countryName(c) === name);
  if (!country) throw new Error(`Unbekanntes Land: ${name}`);
  return country.id;
}

/** Grenzkanten der Vorschau in Planfeldern, soweit sie im Rahmen liegen, auch am Kartenrand. */
export function previewBorders(corner: Field, cols: number, rows: number, blocks: ReadonlyMap<string, Block>): Set<EdgeKey> {
  const { width, height } = boardSize(cols, rows);
  const isShown = (f: Field) => inBoard(cols, rows, f.col, f.row) || inRim(cols, rows, f.col, f.row);
  const borders = new Set<EdgeKey>();
  for (let row = -1; row <= rows; row++) {
    for (let col = -1; col <= cols; col++) {
      if (!isShown({ col, row })) continue;
      const under = fieldUnder(corner, col, row);
      const block = blocks.get(blockKey(blockOf(under)))!;
      neighbors(col, row).forEach((n, d) => {
        const edge = fieldEdge(col, row, d);
        const { x, y } = edgeMidpoint(edge);
        const visible = isShown(n) && x > 0 && y > 0 && x < width && y < height;
        if (visible && block.borders.includes(fieldEdge(under.col, under.row, d))) borders.add(edge);
      });
    }
  }
  return borders;
}
