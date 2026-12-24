/** Map rim from real data: sea, lakes and abroad on the cut-off fields. */
import { automaticGround, type Ground } from '../../core/abroad.ts';
import { boardSize, fieldAt, fieldKey, type Field, type FieldKey } from '../../core/hex.ts';
import { inRim } from '../../core/rim.ts';
import { cellCenter, LAKE, OCEAN, type Raster } from './raster.ts';

interface Shares {
  field: Field;
  cells: number;
  ocean: number;
  lake: number;
}

/**
 * Counts the water cells in the visible part of each rim field. Hills follow the neighbouring fields, because
 * their selection depends on the whole plan. `abroad`: fields abroad, provided they are land.
 */
export function fillRim(
  cols: number,
  rows: number,
  ground: readonly Ground[],
  raster: Raster,
  abroad: ReadonlySet<FieldKey>,
): Map<FieldKey, Ground> {
  const { width, height } = boardSize(cols, rows);
  const rim = new Map<string, Shares>();
  raster.water.forEach((water, i) => {
    if (raster.field[i]! >= 0) return;
    const p = cellCenter(raster, i);
    if (p.x < 0 || p.y < 0 || p.x > width || p.y > height) return;
    const field = fieldAt(p);
    if (!inRim(cols, rows, field.col, field.row)) return;
    const key = fieldKey(field.col, field.row);
    const shares = rim.get(key) ?? { field, cells: 0, ocean: 0, lake: 0 };
    rim.set(key, shares);
    shares.cells++;
    if (water === OCEAN) shares.ocean++;
    if (water === LAKE) shares.lake++;
  });
  return new Map([...rim].map(([key, shares]) => [key, groundFor(shares)]));

  function groundFor({ field, cells, ocean, lake }: Shares): Ground {
    const automatic = automaticGround(cols, rows, ground, field.col, field.row);
    if (ocean + lake >= cells / 2) {
      // Small lakes by the sea are already sea in the plan, it stays that way.
      if (automatic === 'sea' || automatic === 'lake') return automatic;
      return ocean >= lake ? 'sea' : 'lake';
    }
    if (abroad.has(fieldKey(field.col, field.row))) return 'abroad';
    return automatic === 'hill' ? 'hill' : 'land';
  }
}
