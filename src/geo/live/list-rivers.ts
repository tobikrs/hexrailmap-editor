/** Große Flüsse der mitgelieferten Liste auf den Kanten eines Gitters, blockweise und unabhängig vom Ausschnitt. */
import { edgeBetween, edgeFields, HEX_MM, vertexFields, type EdgeKey, type VertexKey } from '../../core/hex.ts';
import { cornersAlong } from '../generate/corners.ts';
import { isLongEnough, type ListedRiver } from '../large-rivers.ts';
import { toMm, type Rect } from '../mercator.ts';
import { blockKey, blockOf, blockRect, type BlockId, type Lattice } from './grid.ts';

const NONE: ReadonlySet<never> = new Set();

export class ListRivers {
  readonly #lattice: Lattice;
  readonly #rivers: { points: ListedRiver['points']; box: Rect }[];
  readonly #laid = new Set<string>();
  readonly #done = new Set<string>();
  readonly #edges = new Map<string, Set<EdgeKey>>();
  readonly #ends = new Map<string, Set<VertexKey>>();
  /** Ecken, an denen ein Fluss beginnt oder durchläuft. */
  readonly #passed = new Set<VertexKey>();

  /** Flüsse bis zu diesem Rang, 0 = größter Strom. */
  constructor(lattice: Lattice, list: readonly ListedRiver[], rank: number) {
    this.#lattice = lattice;
    this.#rivers = list
      .filter((r) => r.rank <= rank && isLongEnough(r, lattice.worldPerMm))
      .map(({ points }) => {
        const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
        return { points, box: { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) } };
      });
  }

  /** Flusskanten, die an ein Feld des Blocks grenzen, auch durch Wasser. */
  edges(block: BlockId): ReadonlySet<EdgeKey> {
    this.#lay(block);
    return this.#edges.get(blockKey(block)) ?? NONE;
  }

  /** Ecken im Block, an denen ein Fluss endet und kein anderer weiterfließt. */
  mouths(block: BlockId): VertexKey[] {
    this.#lay(block);
    return [...(this.#ends.get(blockKey(block)) ?? NONE)].filter((v) => !this.#passed.has(v));
  }

  /** Legt alle Flüsse, die den Block berühren, immer mit ganzem Verlauf. */
  #lay(block: BlockId): void {
    const own = blockKey(block);
    if (this.#done.has(own)) return;
    this.#done.add(own);
    const rect = blockRect(this.#lattice, block);
    const pad = 2 * HEX_MM * this.#lattice.worldPerMm;
    // Über die Datumsgrenze hinaus wiederholt sich die Welt.
    for (let turn = Math.floor(rect.left - pad); turn <= Math.floor(rect.right + pad); turn++) {
      this.#rivers.forEach(({ box, points }, i) => {
        if (box.left + turn > rect.right + pad || box.right + turn < rect.left - pad) return;
        if (box.top > rect.bottom + pad || box.bottom < rect.top - pad) return;
        const key = `${i}|${turn}`;
        if (this.#laid.has(key)) return;
        this.#laid.add(key);
        const path = cornersAlong(points.map((p) => toMm(this.#lattice, { x: p.x + turn, y: p.y })));
        if (path.length < 2) return;
        const end = path.at(-1)!;
        addTo(this.#ends, blockOf(vertexFields(end)[0]!), end);
        path.slice(1).forEach((v, k) => {
          this.#passed.add(path[k]!);
          const edge = edgeBetween(path[k]!, v);
          for (const field of edgeFields(edge)) addTo(this.#edges, blockOf(field), edge);
        });
      });
    }
  }
}

function addTo<T>(map: Map<string, Set<T>>, block: BlockId, value: T): void {
  const key = blockKey(block);
  const set = map.get(key);
  if (set) set.add(value);
  else map.set(key, new Set([value]));
}
