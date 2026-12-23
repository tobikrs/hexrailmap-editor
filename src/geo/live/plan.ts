/** Von der Vorschau zum fertigen Plan: Er übernimmt Hügel und Flüsse, weit draußen auch die Küste. */
import { distance, fieldAt, fieldCenter, fieldEdge, fieldKey, neighbors, type EdgeKey, type Field } from '../../core/hex.ts';
import { generatePlan, type Generated } from '../generate/index.ts';
import type { GenerateOptions, GeoData, Settlement } from '../generate/types.ts';
import type { CoastField } from '../generate/water.ts';
import { loadGeoData, type LoadOptions, type Services } from '../load.ts';
import { projectionOf, toWorld, type Frame } from '../mercator.ts';
import { blockOf, fieldUnder, frameAt, indexInBlock, type BlockId, type BlockRange, type Lattice } from './grid.ts';
import { massAt, type Lands } from './lands.ts';
import type { Block } from './live-map.ts';

/** So viele Felder rings um den Plan braucht der Generator für Küste und Kartenrand. */
const MARGIN = 2;

export interface PreviewCoast extends CoastField {
  /** Landmassen im Feld, zuerst die, für die es steht. */
  masses: readonly number[];
}

/** Der Teil der Vorschau, den der Plan zeigt, in Planfeldern. Lässt sich an einen Worker schicken. */
export interface PlanPart {
  frame: Frame;
  hills: boolean[];
  rivers: EdgeKey[];
  /** `null`, wo der Generator die Küste selbst formt. */
  coast: PreviewCoast[] | null;
}

/** Blöcke, die für einen Plan mit dem ersten Feld bei `corner` fertig sein müssen. */
export function planBlocks(corner: Field, cols: number, rows: number): BlockRange {
  return {
    from: blockOf({ col: corner.col - MARGIN, row: corner.row - MARGIN }),
    // Ein Feld mehr: Beginnt der Plan in einer vorstehenden Reihe, reicht er unten eines weiter.
    to: blockOf({ col: corner.col + cols + MARGIN, row: corner.row + rows - 1 + MARGIN }),
  };
}

/** Schneidet den Plan aus der Vorschau; `null`, solange dort ein Block fehlt. */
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
 * Kartendaten für den fertigen Plan. Höhen fehlen, denn die Hügel stehen schon fest. Wo kaum jemand
 * wohnt, bleibt es bei einer feineren Stufe: Die nächste kostet bei jedem Anhalten über 100 Kacheln.
 */
export const loadPlanData = (frame: Frame, services: Services, options: LoadOptions = {}): Promise<GeoData> =>
  loadGeoData(frame, services, { ...options, heights: false, finerLevels: 1 });

/** Fertiger Plan zu einem Ausschnitt der Vorschau. `data` gehört zu `part.frame`, `lands` ist mit fester Küste nötig. */
export function finishPlan(data: GeoData, options: GenerateOptions, part: PlanPart, lands: Lands | null): Generated {
  const { frame, hills, rivers, coast } = part;
  if (!coast) return generatePlan(data, options, { hills, rivers, riversInland: true });
  if (!lands) throw new Error('Länder fehlen');
  const settlements = onOwnCoast(data.settlements, coast, lands, frame);
  return generatePlan({ ...data, settlements }, options, { hills, rivers, coast });
}

/**
 * Orte bleiben auf ihrer Landmasse: Messina rückt nach Sizilien, nicht aufs Festland. Hat die
 * Landmasse nebenan kein eigenes Feld, zählt eines, in dem sie mit vorkommt, sonst entfällt der Ort.
 */
function onOwnCoast(settlements: readonly Settlement[], coast: readonly PreviewCoast[], lands: Lands, frame: Frame): Settlement[] {
  const projection = projectionOf(frame);
  const fields = new Map(coast.map((c) => [fieldKey(c.col, c.row), c]));
  return settlements.flatMap((s) => {
    const own = fieldAt(s.at);
    const here = fields.get(fieldKey(own.col, own.row));
    const near = [own, ...neighbors(own.col, own.row)].map((f) => fields.get(fieldKey(f.col, f.row)));
    // Nur an der Küste kann der Ort auf die falsche Seite geraten.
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
      // Lieber ein Feld, das für die eigene Landmasse steht, sonst eines, in dem sie mit vorkommt, etwa Attika neben Euböa.
      .sort((a, b) => Number(a.shared) - Number(b.shared) || distance(a.at, s.at) - distance(b.at, s.at));
    return best ? [{ ...s, at: best.at }] : [];
  });
}
