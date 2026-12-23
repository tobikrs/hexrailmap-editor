/** Kartenrand aus echten Daten: Meer, Seen und Ausland auf den angeschnittenen Feldern. */
import { boardSize, fieldAt, fieldKey, type Field } from '../../core/hex.ts';
import { isWater, type Plan, type Terrain } from '../../core/plan.ts';
import { automaticRim, inRim, withRim } from '../../core/rim.ts';
import { cellCenter, countryCells, LAKE, OCEAN, type Raster } from './raster.ts';
import type { Country } from './types.ts';

interface Shares {
  field: Field;
  cells: number;
  ocean: number;
  lake: number;
  home: number;
  foreign: number;
}

/**
 * Zählt die Rasterzellen im sichtbaren Teil jedes Randfelds. Hügel folgen den Nachbarfeldern,
 * denn ihre Auswahl hängt vom ganzen Plan ab.
 */
export function fillRim(
  plan: Plan,
  raster: Raster,
  countries: readonly Country[],
  home: readonly string[] | null,
): Plan {
  const { width, height } = boardSize(plan.cols, plan.rows);
  const countryOf = countryCells(raster, home === null ? [] : countries);
  const rim = new Map<string, Shares>();
  raster.water.forEach((water, i) => {
    if (raster.field[i]! >= 0) return;
    const p = cellCenter(raster, i);
    if (p.x < 0 || p.y < 0 || p.x > width || p.y > height) return;
    const field = fieldAt(p);
    if (!inRim(plan.cols, plan.rows, field.col, field.row)) return;
    const key = fieldKey(field.col, field.row);
    const shares = rim.get(key) ?? { field, cells: 0, ocean: 0, lake: 0, home: 0, foreign: 0 };
    rim.set(key, shares);
    shares.cells++;
    if (water === OCEAN) shares.ocean++;
    if (water === LAKE) shares.lake++;
    const country = countries[countryOf[i]!];
    if (country) shares[home!.includes(country.id) ? 'home' : 'foreign']++;
  });
  return withRim(
    plan,
    [...rim.values()].map((shares) => [shares.field, terrainFor(shares)] as const),
  );

  function terrainFor({ field, cells, ocean, lake, home: own, foreign }: Shares): Terrain {
    const automatic = automaticRim(plan, field.col, field.row);
    if (ocean + lake >= cells / 2) {
      // Kleine Seen am Meer sind im Plan schon Meer, dabei bleibt es.
      if (isWater(automatic)) return automatic;
      return ocean >= lake ? 'sea' : 'lake';
    }
    if (foreign > own) return 'abroad';
    return automatic === 'hill' ? 'hill' : 'land';
  }
}
