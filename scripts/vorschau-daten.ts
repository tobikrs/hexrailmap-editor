// Vorschau und fertiger Plan in Node, für Skripte und Tests.
import { readFileSync } from 'node:fs';
import type { Field } from '../src/core/hex.ts';
import type { WorldAtlas } from '../src/geo/borders.ts';
import type { Services } from '../src/geo/load.ts';
import { blockKey, type BlockId, type BlockRange, type Lattice } from '../src/geo/live/grid.ts';
import { readLands, type Lands } from '../src/geo/live/lands.ts';
import type { Block } from '../src/geo/live/live-map.ts';
import { planBlocks, planPart, type PlanPart } from '../src/geo/live/plan.ts';
import { Preview, type LiveMessage } from '../src/geo/live/preview.ts';

export const worldAtlas = JSON.parse(
  readFileSync(new URL('../node_modules/world-atlas/countries-10m.json', import.meta.url), 'utf8'),
) as WorldAtlas;

let lands: Lands | null = null;
export const allLands = (): Lands => (lands ??= readLands(worldAtlas));

type State = Extract<LiveMessage, { type: 'state' }>;

/** Rechnet alle Blöcke eines Ausschnitts über denselben Weg wie der Worker. Wirft, wenn Kacheln ausbleiben. */
export function previewBlocks(
  lattice: Lattice,
  range: BlockRange,
  services: Services,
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
    preview.show({ lattice, ...range });
  });
}

/** Der Teil der Vorschau unter einem Plan. */
export async function partOf(
  lattice: Lattice,
  corner: Field,
  cols: number,
  rows: number,
  services: Services,
): Promise<{ part: PlanPart; blocks: Map<string, Block>; state: State }> {
  const { blocks, state } = await previewBlocks(lattice, planBlocks(corner, cols, rows), services);
  const blockAt = (id: BlockId) => blocks.get(blockKey(id));
  return { part: planPart(lattice, corner, cols, rows, blockAt)!, blocks, state };
}
