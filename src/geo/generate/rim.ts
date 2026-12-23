/** Kartenrand aus echten Daten: Meer, Seen und Ausland auf den angeschnittenen Feldern. */
import { automaticGround, type Ground } from '../../core/abroad.ts';
import { boardSize, fieldAt, fieldKey, type Field, type FieldKey } from '../../core/hex.ts';
import { inRim } from '../../core/rim.ts';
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
  cols: number,
  rows: number,
  ground: readonly Ground[],
  raster: Raster,
  countries: readonly Country[],
  home: readonly string[] | null,
): Map<FieldKey, Ground> {
  const { width, height } = boardSize(cols, rows);
  const countryOf = countryCells(raster, home === null ? [] : countries);
  const rim = new Map<string, Shares>();
  raster.water.forEach((water, i) => {
    if (raster.field[i]! >= 0) return;
    const p = cellCenter(raster, i);
    if (p.x < 0 || p.y < 0 || p.x > width || p.y > height) return;
    const field = fieldAt(p);
    if (!inRim(cols, rows, field.col, field.row)) return;
    const key = fieldKey(field.col, field.row);
    const shares = rim.get(key) ?? { field, cells: 0, ocean: 0, lake: 0, home: 0, foreign: 0 };
    rim.set(key, shares);
    shares.cells++;
    if (water === OCEAN) shares.ocean++;
    if (water === LAKE) shares.lake++;
    const country = countries[countryOf[i]!];
    if (country) shares[home!.includes(country.id) ? 'home' : 'foreign']++;
  });
  return new Map([...rim].map(([key, shares]) => [key, groundFor(shares)]));

  function groundFor({ field, cells, ocean, lake, home: own, foreign }: Shares): Ground {
    const automatic = automaticGround(cols, rows, ground, field.col, field.row);
    if (ocean + lake >= cells / 2) {
      // Kleine Seen am Meer sind im Plan schon Meer, dabei bleibt es.
      if (automatic === 'sea' || automatic === 'lake') return automatic;
      return ocean >= lake ? 'sea' : 'lake';
    }
    if (foreign > own) return 'abroad';
    return automatic === 'hill' ? 'hill' : 'land';
  }
}
