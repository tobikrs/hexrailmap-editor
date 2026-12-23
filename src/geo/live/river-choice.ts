/**
 * Weniger Flüsse, unter 9 km je Feld: Aus dem Netz bei 100 % entfallen ganze Flüsse, die kürzesten
 * zuerst. Ein Kontingent je Plan spränge beim Verschieben, hier entscheidet allein der Fluss selbst.
 *
 * 1. Ein Lauf ist so lang wie alles, was denselben Namen trägt und zusammenhängt. Wo ein Name endet
 *    und dort ein anderer anfängt, geht der Lauf weiter: Elbe, Norderelbe und Süderelbe sind einer.
 * 2. Läufe ab der Mindestlänge bleiben ganz. Ein Nebenfluss endet deshalb nie im Leeren.
 * 3. Kürzere bleiben, solange sie zwei bleibende Flüsse oder Seen verbinden. Das Meer hält sie nicht,
 *    sonst blieben gerade die kleinsten Küstenflüsse stehen.
 *
 * Eine höhere Mindestlänge lässt immer nur weg, sie bringt nie eine Kante dazu.
 */
import { edgeBetween, edgeVertices, vertexNeighbors, type EdgeKey, type VertexKey } from '../../core/hex.ts';

/** Mindestlänge in Kanten kurz vor 0 %, rund 48 Felder. Dazwischen wächst sie gleichmäßig. */
const LONGEST = 96;
/** Um so viel kürzer dürfen Verbindungen sein. Bis hinunter zu 50 % bleiben deshalb alle. */
const LINK = 48;

/** Mindestlänge in Kanten zu einer Flussdichte zwischen 0 und 1. */
export const leastLength = (density: number): number => Math.ceil(LONGEST * (1 - density));

/** Flusskante von einer Ecke aus gesehen. */
interface Way {
  edge: EdgeKey;
  names: readonly string[];
  to: VertexKey;
}

export class RiverChoice {
  readonly #least: number;
  readonly #namesOf: (edge: EdgeKey) => readonly string[] | null;
  readonly #isHeld: (vertex: VertexKey) => boolean;
  readonly #ways = new Map<VertexKey, readonly Way[]>();
  /** Länge je Kante und Name, höchstens `#least`. */
  readonly #lengths = new Map<string, number>();

  /**
   * `namesOf` nennt die Namen einer Flusskante im vollen Netz, '' ohne Namen, `null` ohne Fluss.
   * `isHeld`: Hier endet kein Fluss im Leeren. Beide dürfen werfen, solange Daten fehlen.
   */
  constructor(least: number, namesOf: (edge: EdgeKey) => readonly string[] | null, isHeld: (vertex: VertexKey) => boolean) {
    this.#least = least;
    this.#namesOf = namesOf;
    this.#isHeld = isHeld;
  }

  keeps(edge: EdgeKey): boolean {
    const [a, b] = edgeVertices(edge);
    const length = this.#lengthOf(edge, a, b);
    if (length >= this.#least) return true;
    if (length < this.#least - LINK) return false;
    return !this.#isLoose(a, b, this.#least) && !this.#isLoose(b, a, this.#least);
  }

  #waysAt(vertex: VertexKey): readonly Way[] {
    let ways = this.#ways.get(vertex);
    if (!ways) {
      ways = vertexNeighbors(vertex).flatMap((to): Way[] => {
        const edge = edgeBetween(vertex, to);
        const names = this.#namesOf(edge);
        return names ? [{ edge, names, to }] : [];
      });
      this.#ways.set(vertex, ways);
    }
    return ways;
  }

  /** Länge des längsten Laufs auf der Kante von `a` nach `b`. */
  #lengthOf(edge: EdgeKey, a: VertexKey, b: VertexKey): number {
    const { names } = this.#waysAt(a).find((way) => way.edge === edge)!;
    return Math.max(...names.map((name) => this.#measure(edge, name, a, b)));
  }

  #measure(edge: EdgeKey, name: string, a: VertexKey, b: VertexKey): number {
    const start = `${name}#${edge}`;
    const known = this.#lengths.get(start);
    if (known !== undefined) return known;
    const run = new Set([start]);
    const edges = new Set([edge]);
    const open = [{ name, vertex: a }, { name, vertex: b }];
    for (const step of open) {
      if (edges.size >= this.#least) break;
      const ways = this.#waysAt(step.vertex);
      const ends = (n: string) => n === '' || ways.filter((way) => way.names.includes(n)).length === 1;
      const goesOver = ends(step.name);
      for (const way of ways) {
        for (const n of way.names) {
          const key = `${n}#${way.edge}`;
          if (run.has(key) || (n !== step.name && !(goesOver && ends(n)))) continue;
          run.add(key);
          edges.add(way.edge);
          open.push({ name: n, vertex: way.to });
        }
      }
    }
    // Wer die Mindestlänge erreicht, gibt sie an alle schon gefundenen Kanten weiter.
    const length = Math.min(edges.size, this.#least);
    for (const key of run) this.#lengths.set(key, length);
    return length;
  }

  /** Führt der Weg von `from` über `vertex` nur zu kurzen Läufen, die alle enden? Nach `depth` Kanten gilt: nein. */
  #isLoose(from: VertexKey, vertex: VertexKey, depth: number): boolean {
    if (depth === 0 || this.#isHeld(vertex)) return false;
    return this.#waysAt(vertex).every(
      ({ edge, to }) =>
        to === from || (this.#lengthOf(edge, vertex, to) < this.#least && this.#isLoose(vertex, to, depth - 1)),
    );
  }
}
