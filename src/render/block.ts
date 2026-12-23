/**
 * Ein Block der Live-Vorschau im Stil des fertigen Plans, in Millimetern seines Gitters: Gelände,
 * Raster, Schraffen und Umrisse. Flüsse liegen über allen Blöcken und kommen gesondert.
 */
import {
  edgeFields,
  edgeVertices,
  fieldCenter,
  fieldEdge,
  fieldVertices,
  HEX_MM,
  neighbor,
  vertexPoint,
  type EdgeKey,
  type Point,
} from '../core/hex.ts';
import { isWater, type Terrain } from '../core/plan.ts';
import { BLOCK_FIELDS, blockOf, fieldInBlock, indexInBlock } from '../geo/live/grid.ts';
import type { Block } from '../geo/live/live-map.ts';
import { hachureSegments, RIVER_WIDTH, waveSegments } from './scene.ts';
import { line, polygon, type Segment, type Shape } from './shapes.ts';
import { COLOR_STYLE } from './style.ts';

/** Gelände eines Gitterfelds, `undefined`, solange sein Block fehlt. */
export type TerrainLookup = (col: number, row: number) => Terrain | undefined;

type Lines = 'waves' | 'land' | 'hill' | 'water' | 'hachure' | 'outline';

/** Reihenfolge und Striche wie in `scene.ts`. */
const PENS: readonly (readonly [Lines, string, number])[] = [
  ['waves', COLOR_STYLE.waves, 0.18],
  ['land', COLOR_STYLE.gridLand, 0.18],
  ['hill', COLOR_STYLE.gridHill, 0.18],
  ['water', COLOR_STYLE.gridWater, 0.18],
  ['hachure', COLOR_STYLE.hachure, 0.28],
  ['outline', COLOR_STYLE.outline, 0.5],
];

export function blockShapes(block: Block, lookup: TerrainLookup): Shape[] {
  const fills: Record<Terrain, Segment[]> = { land: [], hill: [], lake: [], sea: [] };
  const lines: Record<Lines, Segment[]> = { waves: [], land: [], hill: [], water: [], hachure: [], outline: [] };
  const drawn = new Set<EdgeKey>();
  for (let i = 0; i < BLOCK_FIELDS; i++) {
    const { col, row } = fieldInBlock(block, i);
    const own = block.terrain[i]!;
    const center = fieldCenter(col, row);
    const corners = fieldVertices(col, row).map(vertexPoint);
    fills[own].push(...polygon(corners));
    if (isWater(own)) lines.waves.push(...waveSegments(center));
    for (let d = 0; d < 6; d++) {
      const n = neighbor(col, row, d);
      // Fehlt der Nachbarblock noch, gilt das eigene Gelände; kommt er, wird neu gezeichnet.
      const other = lookup(n.col, n.row) ?? own;
      const [a, b] = [corners[d]!, corners[(d + 1) % 6]!];
      if (own === 'hill' && other !== 'hill') lines.hachure.push(...hachureSegments(center, a, b));
      const edge = fieldEdge(col, row, d);
      if (drawn.has(edge)) continue;
      drawn.add(edge);
      const outline = isWater(own) !== isWater(other) || (own === 'hill') !== (other === 'hill');
      lines[outline ? 'outline' : isWater(own) ? 'water' : own === 'hill' ? 'hill' : 'land'].push(...line(a, b));
    }
  }
  return [
    ...Object.entries(fills).flatMap(([terrain, path]): Shape[] =>
      path.length ? [{ type: 'path', path, fill: COLOR_STYLE[terrain as Terrain] }] : [],
    ),
    ...PENS.flatMap(([name, stroke, width]): Shape[] =>
      lines[name].length ? [{ type: 'path', path: lines[name], stroke, width }] : [],
    ),
  ];
}

/** Die Flusskanten eines Blocks. */
export function riverShape(edges: readonly EdgeKey[]): Shape {
  const path = edges.flatMap((edge) => line(...(edgeVertices(edge).map(vertexPoint) as [Point, Point])));
  return { type: 'path', path, stroke: COLOR_STYLE.river, width: RIVER_WIDTH };
}

/**
 * Die Grenzkanten eines Blocks. Auf einem Fluss hat dieser Vorrang, die Grenze säumt ihn auf der
 * Seite des Auslands, wie im fertigen Plan.
 */
export function borderShape(block: Block, { width, color }: { width: number; color: string }): Shape {
  const rivers = new Set(block.rivers);
  const shift = (RIVER_WIDTH + width) / 2;
  const path = block.borders.flatMap((edge) => {
    const [a, b] = edgeVertices(edge).map(vertexPoint) as [Point, Point];
    if (!rivers.has(edge) || !block.abroad) return line(a, b);
    const [first, second] = edgeFields(edge);
    // Eines der beiden Felder gehört sicher zu diesem Block; das andere liegt jeweils gegenüber.
    const inside = blockOf(first).x === block.x && blockOf(first).y === block.y;
    const [own, other] = inside ? [first, second] : [second, first];
    const target = block.abroad[indexInBlock(own)] ? own : other;
    const c = fieldCenter(target.col, target.row);
    const dx = ((c.x - (a.x + b.x) / 2) / (HEX_MM / 2)) * shift;
    const dy = ((c.y - (a.y + b.y) / 2) / (HEX_MM / 2)) * shift;
    return line({ x: a.x + dx, y: a.y + dy }, { x: b.x + dx, y: b.y + dy });
  });
  return { type: 'path', path, stroke: color, width };
}
