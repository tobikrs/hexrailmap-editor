/**
 * Weniger Flüsse, unter 9 km je Feld: Aus dem Netz bei 100 % entfallen ganze Flüsse, die kürzesten
 * zuerst. Ein Kontingent je Plan spränge beim Verschieben, hier entscheidet allein der Fluss selbst.
 *
 * 1. Ein Lauf ist so lang wie alles, was denselben Namen trägt und zusammenhängt. Wo ein Name endet
 *    und dort ein anderer anfängt, geht der Lauf weiter: Elbe, Norderelbe und Süderelbe sind einer.
 * 2. Läufe ab der Mindestlänge bleiben ganz, ebenso jeder Lauf, an dem ein bleibender endet. Sonst
 *    bliebe der Nebenfluss ohne den Hauptfluss, in den er mündet.
 * 3. Kürzere bleiben nur auf einem Weg, der zwei verschiedene Stellen verbindet: Ecken bleibender
 *    Läufe oder Seen. Der Weg geht durch jede Ecke höchstens einmal, ein Ring zählt also nicht, und
 *    er bleibt immer als Ganzes. Das Meer hält ihn nicht, sonst blieben gerade die kleinsten
 *    Küstenflüsse stehen.
 *
 * Eine höhere Mindestlänge lässt immer nur weg, sie bringt nie eine Kante dazu: Kommt ein bleibender
 * Lauf hinzu, zerfällt ein Weg höchstens in kürzere, die wieder zwei Stellen verbinden.
 */
import { edgeBetween, edgeVertices, vertexNeighbors, type EdgeKey, type VertexKey } from '../../core/hex.ts';

/** Mindestlänge in Kanten kurz vor 0 %, rund 48 Felder. Dazwischen wächst sie gleichmäßig. */
const LONGEST = 96;
/** Um so viel kürzer dürfen Läufe auf einer Verbindung sein, bis hinunter zu 50 % also beliebig kurz. */
const LINK = 48;
/** So lang darf eine Verbindung höchstens sein, in Kanten. Schrumpfte das mit der Mindestlänge, ergäben mehr Prozent weniger. */
const FARTHEST = 96;

/** Mindestlänge in Kanten zu einer Flussdichte zwischen 0 und 1. */
export const leastLength = (density: number): number => Math.ceil(LONGEST * (1 - density));

/** Flusskante von einer Ecke aus gesehen. */
interface Way {
  edge: EdgeKey;
  names: readonly string[];
  to: VertexKey;
}

/** Zusammenhängender Lauf. */
interface Run {
  /** In Kanten, höchstens die Mindestlänge. */
  length: number;
  /** `null`, solange niemand gefragt hat. */
  isKept: boolean | null;
  /** Andere Läufe, die an diesem enden. */
  beside: { edge: EdgeKey; name: string }[];
}

/** Strecke kurzer Läufe ohne Abzweig, von `ends[0]` nach `ends[1]`. */
interface Stretch {
  edges: EdgeKey[];
  ends: [VertexKey, VertexKey];
  /** Endet nirgends im Leeren und ist kein Ring. */
  isOpen: boolean;
}

export class RiverChoice {
  readonly #least: number;
  readonly #namesOf: (edge: EdgeKey) => readonly string[] | null;
  readonly #lakeAt: (vertex: VertexKey) => string | null;
  readonly #ways = new Map<VertexKey, readonly Way[]>();
  /** Läufe je Name und Kante. */
  readonly #runs = new Map<string, Run>();
  readonly #anchors = new Map<VertexKey, string | null>();
  readonly #links = new Map<EdgeKey, boolean>();

  /**
   * `namesOf` nennt die Namen einer Flusskante im vollen Netz, '' ohne Namen, `null` ohne Fluss.
   * `lakeAt` nennt den See an einer Ecke, für dieselbe Stelle immer gleich. Beide dürfen werfen,
   * solange Daten fehlen.
   */
  constructor(least: number, namesOf: (edge: EdgeKey) => readonly string[] | null, lakeAt: (vertex: VertexKey) => string | null) {
    this.#least = least;
    this.#namesOf = namesOf;
    this.#lakeAt = lakeAt;
  }

  keeps(edge: EdgeKey): boolean {
    return this.#isKept(edge) || (this.#mayLink(edge) && this.#isLink(edge));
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

  // ---------- Läufe ----------

  /** Der Lauf mit diesem Namen auf dieser Kante. */
  #runOn(edge: EdgeKey, name: string): Run {
    const start = `${name}#${edge}`;
    const known = this.#runs.get(start);
    if (known) return known;
    const run: Run = { length: 0, isKept: null, beside: [] };
    const keys = new Set([start]);
    const edges = new Set([edge]);
    const open = edgeVertices(edge).map((vertex) => ({ name, vertex }));
    let long = edges.size >= this.#least ? run : null;
    for (const step of open) {
      if (long) break;
      const ways = this.#waysAt(step.vertex);
      const ends = (n: string) => n === '' || ways.filter((way) => way.names.includes(n)).length === 1;
      const goesOver = ends(step.name);
      for (const way of ways) {
        for (const n of way.names) {
          const key = `${n}#${way.edge}`;
          if (keys.has(key)) continue;
          if (n !== step.name && !(goesOver && ends(n))) {
            if (ends(n)) run.beside.push({ edge: way.edge, name: n });
            continue;
          }
          keys.add(key);
          edges.add(way.edge);
          open.push({ name: n, vertex: way.to });
          // Kurze Läufe sind sofort vollständig bekannt. Ein bekanntes Stück gehört also zu einem langen.
          long ??= this.#runs.get(key) ?? (edges.size >= this.#least ? run : null);
        }
      }
    }
    run.length = long ? this.#least : edges.size;
    if (long) run.isKept = true;
    for (const key of keys) this.#runs.set(key, run);
    return run;
  }

  /** Lang genug, oder ein bleibender Lauf endet hier. */
  #isKeptRun(run: Run): boolean {
    if (run.isKept !== null) return run.isKept;
    const found = new Set([run]);
    for (const next of found) {
      if (next.isKept) return (run.isKept = true);
      if (next.isKept === null) for (const { edge, name } of next.beside) found.add(this.#runOn(edge, name));
    }
    // Was von hier aus nicht zu finden war, finden die anderen auch nicht.
    for (const lost of found) lost.isKept = false;
    return false;
  }

  /** Gehört die Kante zu einem bleibenden Lauf? */
  #isKept(edge: EdgeKey): boolean {
    return this.#namesOf(edge)!.some((name) => this.#isKeptRun(this.#runOn(edge, name)));
  }

  /** Kurz, aber lang genug für eine Verbindung? */
  #mayLink(edge: EdgeKey): boolean {
    return !this.#isKept(edge) && this.#namesOf(edge)!.some((name) => this.#runOn(edge, name).length >= this.#least - LINK);
  }

  // ---------- Verbindungen ----------

  /** Bleibende Stelle an dieser Ecke, sonst `null`. Ecken am selben See sind dieselbe Stelle. */
  #anchorAt(vertex: VertexKey): string | null {
    let anchor = this.#anchors.get(vertex);
    if (anchor === undefined) {
      const isKept = this.#waysAt(vertex).some(({ edge }) => this.#isKept(edge));
      anchor = isKept ? vertex : this.#lakeAt(vertex);
      this.#anchors.set(vertex, anchor);
    }
    return anchor;
  }

  /** Kurze Kanten an dieser Ecke, über die eine Verbindung laufen darf. */
  #linksAt(vertex: VertexKey): readonly Way[] {
    return this.#waysAt(vertex).filter(({ edge }) => this.#mayLink(edge));
  }

  #isLink(edge: EdgeKey): boolean {
    const known = this.#links.get(edge);
    if (known !== undefined) return known;
    const stretch = this.#stretchAt(edge);
    const way = stretch.isOpen ? this.#connect(stretch) : null;
    // Jede Kante auf dem gefundenen Weg hat damit selbst einen.
    for (const kept of way ?? []) this.#links.set(kept, true);
    if (!way) for (const lost of stretch.edges) this.#links.set(lost, false);
    return way !== null;
  }

  /** Von der Kante aus in beide Richtungen bis zu einer bleibenden Stelle, einem Abzweig oder dem Ende. */
  #stretchAt(edge: EdgeKey): Stretch {
    const edges = [edge];
    const ends = edgeVertices(edge);
    for (const side of [0, 1] as const) {
      let from = edge;
      while (this.#anchorAt(ends[side]) === null) {
        const on = this.#linksAt(ends[side]).filter((way) => way.edge !== from);
        if (on.length > 1) break;
        // Ein Ring führt zum Anfang zurück, eine zu lange Strecke verbindet ohnehin nichts.
        if (on.length === 0 || on[0]!.edge === edge || edges.length >= FARTHEST) return { edges, ends, isOpen: false };
        from = on[0]!.edge;
        edges.push(from);
        ends[side] = on[0]!.to;
      }
    }
    return { edges, ends, isOpen: ends[0] !== ends[1] };
  }

  /**
   * Kanten des kürzesten Wegs durch die Strecke zwischen zwei verschiedenen bleibenden Stellen, `null`
   * ohne einen. Gesucht sind zwei Wege von ihren Enden aus, die sich nirgends berühren: erst der eine,
   * dann der andere, der den ersten dabei umlegen darf (kürzeste Wege im Restnetz).
   */
  #connect({ edges, ends }: Stretch): EdgeKey[] | null {
    const own = new Set(edges);
    /** Belegte Schritte, je Knoten der nächste. Jede Ecke hat einen Eingang `<` und einen Ausgang `>`. */
    const next = new Map<string, string>();
    const before = new Map<string, string>();
    let left = FARTHEST - edges.length;
    /** Um so viel kann der zweite Weg wieder kürzer werden, wenn er den ersten umlegt. */
    let refund = 0;
    for (let round = 0; round < 2; round++) {
      const cost = new Map<string, number>();
      const cameFrom = new Map<string, string>();
      const open: string[] = [];
      const reach = (node: string, from: string, price: number) => {
        if (price > left + refund || price >= (cost.get(node) ?? Infinity)) return;
        cost.set(node, price);
        cameFrom.set(node, from);
        open.push(node);
      };
      for (const end of ends) if (before.get(`<${end}`) !== 'start') reach(`<${end}`, 'start', 0);
      let goal: string | null = null;
      for (const node of open) {
        const price = cost.get(node)!;
        const vertex = node.slice(1);
        const back = before.get(node);
        // Bleibende Stelle, jede nur einmal.
        if (node[0] === '=') {
          if (back) reach(back, node, price);
          else if (price <= left && price < (goal === null ? Infinity : cost.get(goal)!)) goal = node;
          // Der erste Weg wächst Schritt für Schritt, sein erstes Ziel ist das nächste.
          if (goal && round === 0) break;
          continue;
        }
        // Rückwärts über einen belegten Schritt: Der erste Weg geht dort künftig anders.
        if (back && back !== 'start') reach(back, node, price - (node[0] === '<' ? 1 : 0));
        if (node[0] === '<') {
          const anchor = this.#anchorAt(vertex);
          const to = anchor === null ? `>${vertex}` : `=${anchor}`;
          if (next.get(node) !== to) reach(to, node, price);
          continue;
        }
        for (const way of this.#linksAt(vertex)) {
          if (!own.has(way.edge) && next.get(node) !== `<${way.to}`) reach(`<${way.to}`, node, price + 1);
        }
      }
      if (goal === null) return null;
      refund = cost.get(goal)!;
      left -= refund;
      const steps: [string, string][] = [];
      for (let node = goal; node !== 'start'; node = cameFrom.get(node)!) steps.push([cameFrom.get(node)!, node]);
      // Erst alle aufgehobenen Schritte lösen, dann die neuen eintragen.
      const undone = steps.filter(([from, to]) => next.get(to) === from);
      for (const [from, to] of undone) {
        next.delete(to);
        before.delete(from);
      }
      for (const [from, to] of steps) {
        if (undone.some(([f, t]) => f === from && t === to)) continue;
        if (from !== 'start') next.set(from, to);
        before.set(to, from);
      }
    }
    const way = [...edges];
    for (const [from, to] of next) if (from[0] === '>') way.push(edgeBetween(from.slice(1), to.slice(1)));
    return way;
  }
}
