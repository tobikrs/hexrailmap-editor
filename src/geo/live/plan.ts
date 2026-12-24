/** From the preview to the finished plan: it takes over hills and rivers, far out the coast too. */
import { distance, fieldAt, fieldCenter, fieldEdge, fieldKey, neighbors, type EdgeKey, type Field } from '../../core/hex.ts';
import { generatePlan, type Generated } from '../generate/index.ts';
import type { GenerateOptions, GeoData, Settlement } from '../generate/types.ts';
import type { CoastField } from '../generate/water.ts';
import { loadGeoData, type LoadOptions, type Services } from '../load.ts';
import { projectionOf, toWorld, type Frame } from '../mercator.ts';
import { blockOf, fieldUnder, frameAt, indexInBlock, type BlockId, type BlockRange, type Lattice } from './grid.ts';
import { massAt, type Lands } from './lands.ts';
import type { Block } from './live-map.ts';

/** The generator needs this many fields around the plan for coast and map rim. */
const MARGIN = 2;

export interface PreviewCoast extends CoastField {
  /** Landmasses in the field, first the one it stands for. */
  masses: readonly number[];
}

/** The part of the preview that the plan shows, in plan fields. Can be sent to a worker. */
export interface PlanPart {
  frame: Frame;
  hills: boolean[];
  rivers: EdgeKey[];
  /** `null` where the generator forms the coast itself. */
  coast: PreviewCoast[] | null;
}

/** Blocks that must be finished for a plan with the first field at `corner`. */
export function planBlocks(corner: Field, cols: number, rows: number): BlockRange {
  return {
    from: blockOf({ col: corner.col - MARGIN, row: corner.row - MARGIN }),
    // One field more: if the plan starts in a protruding row, it reaches one further at the bottom.
    to: blockOf({ col: corner.col + cols + MARGIN, row: corner.row + rows - 1 + MARGIN }),
  };
}

/** Cuts the plan out of the preview; `null` while a block is missing there. */
export function planPart(
  lattice: Lattice,
  corner: Field,
  cols: number,
  rows: number,
  blockAt: (id: BlockId) => Block | null | undefined,
): PlanPart | null {
  const part: PlanPart = { frame: frameAt(lattice, corner, cols, rows), hills: [], rivers: [], coast: null };
  const coast: PreviewCoast[] = [];
  const rivers = new Set<EdgeKey>();
  let shaped = false;
  for (let row = -MARGIN; row < rows + MARGIN; row++) {
    for (let col = -MARGIN; col < cols + MARGIN; col++) {
      const under = fieldUnder(corner, col, row);
      const block = blockAt(blockOf(under));
      if (!block) return null;
      const i = indexInBlock(under);
      const terrain = block.terrain[i]!;
      if (block.masses) {
        shaped = true;
        coast.push({ col, row, ground: terrain === 'sea' || terrain === 'lake' ? terrain : 'land', masses: block.masses[i]! });
      }
      if (col < 0 || row < 0 || col >= cols || row >= rows) continue;
      part.hills.push(block.hills[i]!);
      const course = courseOf(block);
      for (let d = 0; d < 6; d++) if (course.has(fieldEdge(under.col, under.row, d))) rivers.add(fieldEdge(col, row, d));
    }
  }
  return { ...part, rivers: [...rivers], coast: shaped ? coast : null };
}

const courses = new WeakMap<Block, ReadonlySet<EdgeKey>>();
function courseOf(block: Block): ReadonlySet<EdgeKey> {
  let course = courses.get(block);
  if (!course) courses.set(block, (course = new Set(block.course)));
  return course;
}

/**
 * Map data for the finished plan. Heights are missing, because the hills are already fixed. Where hardly
 * anybody lives, it stays with a finer level: the next one costs over 100 tiles at every stop.
 */
export const loadPlanData = (frame: Frame, services: Services, options: LoadOptions = {}): Promise<GeoData> =>
  loadGeoData(frame, services, { ...options, heights: false, finerLevels: 1 });

/**
 * Finished plan for an excerpt of the preview. `data` belongs to `part.frame`, `lands` is needed with a fixed
 * coast.
 */
export function finishPlan(data: GeoData, options: GenerateOptions, part: PlanPart, lands: Lands | null): Generated {
  const { frame, hills, rivers, coast } = part;
  if (!coast) return generatePlan(data, options, { hills, rivers, riversInland: true });
  if (!lands) throw new Error('Länder fehlen');
  const settlements = onOwnCoast(data.settlements, coast, lands, frame);
  return generatePlan({ ...data, settlements }, options, { hills, rivers, coast });
}

/**
 * Places stay on their landmass: Messina moves to Sicily, not to the mainland. If the landmass has no field
 * of its own next to it, one in which it also occurs counts, otherwise the place is dropped.
 */
function onOwnCoast(settlements: readonly Settlement[], coast: readonly PreviewCoast[], lands: Lands, frame: Frame): Settlement[] {
  const projection = projectionOf(frame);
  const fields = new Map(coast.map((c) => [fieldKey(c.col, c.row), c]));
  return settlements.flatMap((s) => {
    const own = fieldAt(s.at);
    const here = fields.get(fieldKey(own.col, own.row));
    const near = [own, ...neighbors(own.col, own.row)].map((f) => fields.get(fieldKey(f.col, f.row)));
    // Only at the coast can the place end up on the wrong side.
    if (!here || (here.masses.length < 2 && near.every((f) => !f || f.masses[0] === here.masses[0]))) return [s];
    const { x, y } = toWorld(projection, s.at);
    const mass = massAt(lands, x, y);
    if (mass < 0 || mass === here.masses[0]) return [s];
    const [best] = near
      .flatMap((f) =>
        f && f.ground === 'land' && f.masses.includes(mass)
          ? [{ at: fieldCenter(f.col, f.row), shared: f.masses[0] !== mass }]
          : [],
      )
      // Rather a field that stands for the own landmass, otherwise one in which it also occurs, such as
      // Attica next to Euboea.
      .sort((a, b) => Number(a.shared) - Number(b.shared) || distance(a.at, s.at) - distance(b.at, s.at));
    return best ? [{ ...s, at: best.at }] : [];
  });
}
