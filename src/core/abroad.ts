/**
 * Ausland als Fläche, wie in Plandateien bis Format 3 und intern im Generator. Im Plan selbst gibt
 * es nur die Grenze als Linie; hier wird das eine in das andere umgewandelt.
 */
import { fieldEdge, fieldKey, neighbors, parseField, type EdgeKey, type FieldKey } from './hex.ts';
import { allFields, type Plan, type Terrain } from './plan.ts';
import { canCarryBorder, rimFields, rimVote, withRim } from './rim.ts';

export type Ground = Terrain | 'abroad';

/** Wie bei `automaticRim`, mit dem Ausland vor dem Flachland. */
const PRIORITY: readonly Ground[] = ['sea', 'lake', 'hill', 'abroad', 'land'];

export const automaticGround = (
  cols: number,
  rows: number,
  ground: readonly Ground[],
  col: number,
  row: number,
): Ground =>
  rimVote(
    (c, r) => (c >= 0 && r >= 0 && c < cols && r < rows ? ground[r * cols + c] : undefined),
    PRIORITY,
    col,
    row,
  );

const asTerrain = (ground: Ground): Terrain => (ground === 'abroad' ? 'land' : ground);

/**
 * Setzt Gelände und Kartenrand in den Plan ein: Auslandsfelder werden Flachland, und wo Ausland an
 * anderes Land stößt, entsteht eine Grenze. Zum Wasser hin entsteht keine.
 */
export function withAbroadAsBorders(
  plan: Plan,
  ground: readonly Ground[],
  rim: ReadonlyMap<FieldKey, Ground>,
): Plan {
  const { cols, rows } = plan;
  const surface = new Map<FieldKey, Ground>(
    allFields(plan).map(({ col, row }, i) => [fieldKey(col, row), ground[i]!]),
  );
  for (const { col, row } of rimFields(cols, rows)) {
    const key = fieldKey(col, row);
    surface.set(key, rim.get(key) ?? automaticGround(cols, rows, ground, col, row));
  }

  const terrain = ground.map(asTerrain);
  const bare: Plan = { ...plan, terrain, rim: new Map(), borders: new Set() };
  const next = withRim(
    bare,
    rimFields(cols, rows).map((f) => [f, asTerrain(surface.get(fieldKey(f.col, f.row))!)] as const),
  );

  const borders = new Set<EdgeKey>();
  for (const [key, own] of surface) {
    if (own !== 'abroad') continue;
    const { col, row } = parseField(key);
    neighbors(col, row).forEach((n, d) => {
      // Wasser und alles hinter dem Rahmen weist `canCarryBorder` ab.
      const edge = fieldEdge(col, row, d);
      if (surface.get(fieldKey(n.col, n.row)) !== 'abroad' && canCarryBorder(next, edge)) borders.add(edge);
    });
  }
  return { ...next, borders };
}
