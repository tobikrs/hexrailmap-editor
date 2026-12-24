/**
 * Country per field, the same rule for preview and finished plan. It depends only on the location: what
 * counts is the country with the largest share of the field, measured at the same points around every field
 * centre. Where the country areas know only sea, at coasts and small islands, the nearest country in the
 * world counts.
 */
import { fieldCenter, HEX_MM, HEX_RADIUS, type Field } from '../../core/hex.ts';
import { toWorld, type Projection } from '../mercator.ts';
import { BLOCK, BLOCK_FIELDS, BLOCK_HEIGHT, BLOCK_WIDTH, blockKey, blockOf, indexInBlock, type BlockId } from './grid.ts';
import { fillArea, nearestArea, type Lands } from './lands.ts';
import { inBlock } from './measure.ts';

/**
 * Sample points per field width and per row, around 320 per field. Odd rows are shifted by 10 points, so the
 * points lie the same in every field, no matter where block or plan begin.
 */
const [ACROSS, DOWN] = [20, 16];
const [DX, DY] = [HEX_MM / ACROSS, (1.5 * HEX_RADIUS) / DOWN];
const WIDTH = (BLOCK + 0.5) * ACROSS;
const HEIGHT = Math.ceil((BLOCK_HEIGHT + HEX_RADIUS / 2) / DY);
/** Field within the block per sample point, -1 outside. */
const FIELD_AT = Int8Array.from({ length: WIDTH * HEIGHT }, (_, i) =>
  inBlock({ x: ((i % WIDTH) + 0.5) * DX, y: (Math.floor(i / WIDTH) + 0.5) * DY }),
);

export class CountryMap {
  readonly #lattice: Projection;
  readonly #lands: Lands;
  readonly #blocks = new Map<string, readonly (string | null)[]>();
  readonly #nearest = new Map<string, string>();

  constructor(lattice: Projection, lands: Lands) {
    this.#lattice = lattice;
    this.#lands = lands;
  }

  /**
   * Country (`Country.id`) with the largest share of the field; `null` where the country areas know only sea.
   */
  measured(field: Field): string | null {
    const id = blockOf(field);
    const key = blockKey(id);
    let block = this.#blocks.get(key);
    if (!block) this.#blocks.set(key, (block = this.#measure(id)));
    return block[indexInBlock(field)]!;
  }

  /** Country to which the field belongs if it is land. */
  at(field: Field): string {
    const measured = this.measured(field);
    if (measured !== null) return measured;
    const key = `${field.col},${field.row}`;
    let id = this.#nearest.get(key);
    if (id === undefined) {
      const { x, y } = toWorld(this.#lattice, fieldCenter(field.col, field.row));
      id = this.#lands.countries[nearestArea(this.#lands, x, y).country]!.id;
      this.#nearest.set(key, id);
    }
    return id;
  }

  #measure({ x, y }: BlockId): (string | null)[] {
    const { worldPerMm } = this.#lattice;
    const { x: left, y: top } = toWorld(this.#lattice, { x: x * BLOCK_WIDTH, y: y * BLOCK_HEIGHT });
    const samples = { left, top, dx: DX * worldPerMm, dy: DY * worldPerMm, width: WIDTH, height: HEIGHT };
    const [right, bottom] = [left + WIDTH * samples.dx, top + HEIGHT * samples.dy];
    const counts = new Map<string, Uint16Array>();
    const { areas, countries } = this.#lands;
    for (let turn = Math.floor(left) - 1; turn <= Math.floor(right) + 1; turn++) {
      for (const a of areas) {
        if (a.left + turn > right || a.right + turn < left || a.top > bottom || a.bottom < top) continue;
        const { id } = countries[a.country]!;
        const own = counts.get(id) ?? new Uint16Array(BLOCK_FIELDS);
        counts.set(id, own);
        fillArea(a.rings, { ...samples, left: left - turn }, (from, to) => {
          for (let i = from; i < to; i++) if (FIELD_AT[i]! >= 0) own[FIELD_AT[i]!]!++;
        });
      }
    }
    // On a tie a fixed order applies, so that nothing depends on chance.
    const sorted = [...counts].sort(([a], [b]) => (a < b ? -1 : 1));
    return Array.from({ length: BLOCK_FIELDS }, (_, field) => {
      let [best, most]: [string | null, number] = [null, 0];
      for (const [id, own] of sorted) if (own[field]! > most) [best, most] = [id, own[field]!];
      return best;
    });
  }
}
