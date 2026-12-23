/** Vorschau und fertiger Plan einer Gegend aus den Testdaten. Je Gegend eine Testdatei, damit sie nebeneinander laufen. */
import { describe, expect, test } from 'vitest';
import { offlineServices, readBundle } from '../../scripts/node-services.ts';
import { PREVIEWS, REGIONS } from '../../scripts/referenzgegenden.ts';
import { allLands, countryId, partOf, previewBlocks, previewBorders, type Settings } from '../../scripts/vorschau-daten.ts';
import { edgeBetween, edgeFields, edgeVertices, fieldEdge, fieldKey, inBoard, neighbors, vertexFields, vertexNeighbors, type EdgeKey, type Field, type VertexKey } from '../../src/core/hex.ts';
import { isWater, type Plan } from '../../src/core/plan.ts';
import { inRim, surfaceAt } from '../../src/core/rim.ts';
import { countriesIn } from '../../src/geo/borders.ts';
import { createBoard, groupFields } from '../../src/geo/generate/board.ts';
import { HillMap, MAX_HILL_GROUP } from '../../src/geo/generate/hills.ts';
import { DEFAULT_OPTIONS, type GeoData } from '../../src/geo/generate/types.ts';
import { listedRivers } from '../../src/geo/large-rivers.ts';
import { CountryMap } from '../../src/geo/live/countries.ts';
import { BLOCK, blockKey, blockOf, blockRect, blocksOf, fieldInBlock, fieldUnder, frameAt, indexInBlock, metersAt, type BlockId } from '../../src/geo/live/grid.ts';
import { LiveMap, needs, type Block, type Homeland, type LiveTiles } from '../../src/geo/live/live-map.ts';
import { blockRelief } from '../../src/geo/live/measure.ts';
import { makePlan } from '../../src/geo/live/plan-worker.ts';
import { finishPlan, loadPlanData, planBlocks, planPart, type PlanPart } from '../../src/geo/live/plan.ts';
import { TileStore } from '../../src/geo/live/tile-store.ts';
import { loadGeoData, type Services } from '../../src/geo/load.ts';
import { tilesIn } from '../../src/geo/mercator.ts';
import { BORDER_SOURCE } from '../../src/geo/sources.ts';

const bundle = (name: string) => readBundle(new URL(`../fixtures/${name}.gz`, import.meta.url).pathname);

/** Karte einer Gegend ganz ohne Vorschau-Steuerung, für beliebige Reihenfolgen. */
async function mapOf(tiles: LiveTiles, id: string): Promise<LiveMap> {
  const { lattice } = PREVIEWS.find((p) => p.id === id)!;
  const wanted = needs(lattice);
  return new LiveMap(lattice, tiles, {
    lands: wanted.lands ? allLands() : null,
    rivers: wanted.rivers ? await listedRivers() : null,
  });
}

interface Expected {
  /** Für die Gegend liegen auch die Kartendaten des fertigen Plans vor. */
  hasPlan: boolean;
  /** Je Heimatland: Grenzkanten im fertigen Plan und wie viele davon oder zusätzlich in der Vorschau abweichen. */
  homes: Readonly<Record<string, readonly [borders: number, differ: number]>>;
  /**
   * Flusskanten im fertigen Plan bei 0, 50, 100 und 200 % und wie viele davon oder zusätzlich in der
   * Vorschau abweichen; ohne und mit dem ersten Heimatland gleich.
   */
  sliders: readonly (readonly [rivers: number, differ: number])[];
  /** Mindestens so viele Flusskanten zeigt die Vorschau. */
  rivers?: number;
  /** Höchstens dieser Anteil der Felder wechselt nah dran zwischen Wasser und Land. */
  water?: number;
}

export function testPreview(id: string, { hasPlan, homes, sliders, rivers = 50, water = 0.04 }: Expected): void {
  const { lattice, corner, cols, rows, frame } = PREVIEWS.find((p) => p.id === id)!;
  const range = planBlocks(corner, cols, rows);
  const far = needs(lattice).lands;
  const isRegion = REGIONS.some((r) => r.id === id);

  let ready: ReturnType<typeof prepare> | null = null;
  const prepared = () => (ready ??= prepare());
  async function prepare() {
    const files = new Map([...(isRegion ? await bundle(`${id}.kacheln`) : []), ...(await bundle(`${id}.vorschau`))]);
    const services = offlineServices(files);
    const { part, blocks } = await partOf(lattice, corner, cols, rows, services);
    let wake = () => {};
    const store = new TileStore(services, () => wake());
    /** Wartet, bis der Kachelspeicher alles für diese Blöcke hat. */
    const fill = async (map: LiveMap, ids: readonly BlockId[], homeland: Homeland | null = null) => {
      while (ids.filter((b) => !map.block(b, homeland)).length > 0) await new Promise<void>((resolve) => (wake = resolve));
    };
    return { services, part, blocks, store, fill };
  }

  const dataFor = async (services: Services, part: PlanPart, fewPlaces = false): Promise<GeoData> => {
    if (hasPlan) {
      const countries = countriesIn(allLands(), part.frame);
      // Kleinere Ausschnitte haben weniger Orte und fragten sonst nach nicht gespeicherten Kacheln.
      if (fewPlaces) return loadGeoData(part.frame, services, { countries, heights: false, finerLevels: 0 });
      return loadPlanData(part.frame, services, { countries });
    }
    // Ohne Orte und Gewässer: Weit draußen kommen Wasser, Hügel und Flüsse allein aus der Vorschau.
    return {
      cols: part.frame.cols, rows: part.frame.rows, metersPerField: frame.metersPerField, water: [], waterways: [], largeRivers: null,
      settlements: [], ferries: [], elevation: null, countries: countriesIn(allLands(), part.frame), borders: [],
    };
  };
  const blockUnder = (blocks: ReadonlyMap<string, Block>, col: number, row: number) => {
    const under = fieldUnder(corner, col, row);
    return { under, block: blocks.get(blockKey(blockOf(under)))! };
  };

  test('jeder Block ist gleich, egal in welcher Reihenfolge und aus welchem Ausschnitt', async () => {
    const { blocks, store, fill } = await prepared();
    const ids = [...blocksOf(range)];
    await fill(await mapOf(store, id), ids);
    // Rückwärts, und jeder dritte Block ganz allein auf einer frischen Karte.
    const backwards = await mapOf(store, id);
    for (const b of ids.toReversed()) expect(backwards.block(b)).toEqual(blocks.get(blockKey(b)));
    for (const b of ids.filter((_, i) => i % 3 === 0)) {
      expect((await mapOf(store, id)).block(b)).toEqual(blocks.get(blockKey(b)));
    }
  });

  test('Kacheln in beliebiger Reihenfolge ändern nichts', async () => {
    const { blocks, services } = await prepared();
    // Jede Antwort kommt verzögert, die zuerst gefragten zuletzt.
    let open = 0;
    const late: Services = {
      ...services,
      get: async (url) => {
        const turns = 6 - (open++ % 6);
        for (let i = 0; i < turns; i++) await new Promise((resolve) => setImmediate(resolve));
        return services.get(url);
      },
    };
    expect((await previewBlocks(lattice, range, late)).blocks).toEqual(blocks);
  });

  test('fertiger Plan passt zur Vorschau', async () => {
    const { blocks, part, services } = await prepared();
    const { plan } = finishPlan(await dataFor(services, part), DEFAULT_OPTIONS, part, allLands());
    let [wet, hills] = [0, 0];
    const visible = new Set<string>();
    plan.terrain.forEach((terrain, f) => {
      const [col, row] = [f % cols, Math.floor(f / cols)];
      const { under, block } = blockUnder(blocks, col, row);
      const live = block.terrain[indexInBlock(under)]!;
      if (terrain !== live) isWater(terrain) || isWater(live) ? wet++ : hills++;
      const edges = new Set(block.rivers);
      for (let d = 0; d < 6; d++) {
        const edge = fieldEdge(col, row, d);
        if (edges.has(fieldEdge(under.col, under.row, d)) && edgeFields(edge).every((n) => inBoard(cols, rows, n.col, n.row))) visible.add(edge);
      }
    });
    expect(plan.terrain).toHaveLength(cols * rows);
    expect(wet).toBeLessThanOrEqual(far ? 0 : water * plan.terrain.length);
    expect(hills).toBe(0);
    // Flusskanten ändern sich nur, wo der fertige Plan die Küste nah dran anders zieht.
    const changed = [...visible].filter((e) => !plan.rivers.has(e)).concat([...plan.rivers].filter((e) => !visible.has(e)));
    expect(visible.size).toBeGreaterThanOrEqual(rivers);
    expect(changed.filter((e) => sameGround(plan, blocks, e))).toEqual([]);
    if (far) expect(changed).toEqual([]);
  });

  describe.each(Object.entries(homes))('mit Heimatland %s', (name, [borderCount, differCount]) => {
    const home = [countryId(name)];
    const prepareHome = async () => {
      const { services } = await prepared();
      const { blocks } = await previewBlocks(lattice, range, services, { home });
      return { services, blocks };
    };
    let made: ReturnType<typeof prepareHome> | null = null;
    const atHome = () => (made ??= prepareHome());
    /** Fertiger Plan mit dem ersten Feld bei `at`. */
    const planAt = async (at: Field, width: number, height: number): Promise<Plan> => {
      const { services, blocks } = await atHome();
      const part = planPart(lattice, at, width, height, (b) => blocks.get(blockKey(b)))!;
      return finishPlan(await dataFor(services, part, true), { ...DEFAULT_OPTIONS, home }, part, allLands()).plan;
    };

    test('Vorschau und fertiger Plan haben dieselben Grenzkanten und Hügel', async () => {
      const { blocks } = await atHome();
      const plan = await planAt(corner, cols, rows);
      const live = previewBorders(corner, cols, rows, blocks);
      expect(plan.borders.size).toBe(borderCount);
      const liveAt = ({ col, row }: Field) => {
        const { under, block } = blockUnder(blocks, col, row);
        return block.terrain[indexInBlock(under)]!;
      };
      // Nur wo der Plan nah dran die Küste anders zieht, dürfen Kanten abweichen, denn am Wasser liegt keine.
      const moved = (f: Field) => isWater(surfaceAt(plan, f.col, f.row)) !== isWater(liveAt(f));
      const differ = [...live].filter((e) => !plan.borders.has(e)).concat([...plan.borders].filter((e) => !live.has(e)));
      expect(differ.filter((e) => !edgeFields(e).some(moved))).toEqual([]);
      expect(differ).toHaveLength(differCount);

      const hills = plan.terrain.flatMap((t, f) => {
        const field = { col: f % cols, row: Math.floor(f / cols) };
        return moved(field) ? [] : [[t === 'hill', liveAt(field) === 'hill']];
      });
      expect(hills.map(([inPlan]) => inPlan)).toEqual(hills.map(([, inPreview]) => inPreview));
    });

    // Nur mit dem ersten Land: Ein kleiner Teil des Plans hat zu wenig Orte und fragte nach nicht gespeicherten Kacheln.
    if (hasPlan && name === Object.keys(homes)[0]) {
      test('der Plan-Worker rechnet mit demselben Heimatland', async () => {
        const { blocks, services } = await atHome();
        const part = planPart(lattice, corner, cols, rows, (b) => blocks.get(blockKey(b)))!;
        const lands = async () => allLands();
        const { plan } = await makePlan(part, { ...DEFAULT_OPTIONS, home }, services, lands);
        expect(plan.borders).toEqual((await planAt(corner, cols, rows)).borders);
        expect(plan.sources).toContain(BORDER_SOURCE);
        // Ohne Heimatland weder Grenzen noch deren Quelle.
        const open = (await makePlan(part, DEFAULT_OPTIONS, services, lands)).plan;
        expect(open.borders.size).toBe(0);
        expect(open.sources).not.toContain(BORDER_SOURCE);
      });
    }

    test('verschoben bleiben Land, Grenze und Hügel auf der gemeinsamen Fläche gleich', async () => {
      const size = [cols - 6, rows - 5] as const;
      const cut = async (dc: number, dr: number) => {
        const at = { col: corner.col + dc, row: corner.row + dr };
        const plan = await planAt(at, ...size);
        const owner = new Map(countriesIn(allLands(), frameAt(lattice, at, ...size)).flatMap((c) => c.fields.map((f) => [f, c.id] as const)));
        return new Map(
          plan.terrain.map((terrain, f) => {
            const [col, row] = [f % size[0], Math.floor(f / size[0])];
            const under = fieldUnder(at, col, row);
            // Am Rand des Plans zählt nur, was in beiden Ausschnitten im Rahmen liegt.
            const edges = neighbors(col, row).map((n, d) =>
              inBoard(...size, n.col, n.row) || inRim(...size, n.col, n.row) ? plan.borders.has(fieldEdge(col, row, d)) : null,
            );
            const near = [{ col, row }, ...neighbors(col, row)].map((n) => isWater(surfaceAt(plan, n.col, n.row)));
            return [fieldKey(under.col, under.row), { country: owner.get(fieldKey(col, row)), terrain, edges, near }] as const;
          }),
        );
      };
      const here = await cut(0, 0);
      for (const [dc, dr] of [[5, 4], [3, 3], [0, 1]] as const) {
        const there = await cut(dc, dr);
        const shared = [...here].flatMap(([key, a]) => (there.has(key) ? [[a, there.get(key)!] as const] : []));
        expect(shared.length).toBeGreaterThanOrEqual((size[0] - dc - 1) * (size[1] - dr));
        for (const [a, b] of shared) {
          expect(b.country).toBe(a.country);
          // Nah dran zieht der fertige Plan die Küste nach dem Ausschnitt, das gilt auch ohne Heimatland.
          if (far) expect(b.terrain).toBe(a.terrain);
          else if (isWater(a.terrain) === isWater(b.terrain)) expect(b.terrain).toBe(a.terrain);
          a.edges.forEach((edge, d) => {
            const known = edge !== null && b.edges[d] !== null;
            const coastMoved = a.near[0] !== b.near[0] || a.near[d + 1] !== b.near[d + 1];
            if (known && (far || !coastMoved)) expect(b.edges[d]).toBe(edge);
          });
        }
      }
    });

    test('jeder Block ist gleich, egal welches Heimatland vorher galt', async () => {
      const { blocks } = await atHome();
      const { store, fill, blocks: plain } = await prepared();
      const map = await mapOf(store, id);
      const ids = [...blocksOf(range)];
      const countries = new CountryMap(lattice, allLands());
      const homeland = { home, countries };
      await fill(map, ids, homeland);
      for (const b of ids.toReversed()) {
        map.block(b, { home: ['000'], countries });
        expect(map.block(b, homeland)).toEqual(blocks.get(blockKey(b)));
        // Ohne Heimatland gibt es weder Ausland noch Grenzen.
        expect(map.block(b)).toEqual(plain.get(blockKey(b)));
        expect(map.block(b)).toMatchObject({ abroad: null, borders: [] });
      }
    });
  });

  /** Beide Felder an der Kante sind im Plan und in der Vorschau gleich. */
  const sameGround = (plan: Plan, blocks: ReadonlyMap<string, Block>, edge: string) =>
    edgeFields(edge).every(({ col, row }) => {
      const { under, block } = blockUnder(blocks, col, row);
      return plan.terrain[row * cols + col] === block.terrain[indexInBlock(under)];
    });

  test('verschobener Plan zeigt auf der gemeinsamen Fläche dasselbe', async () => {
    const { blocks } = await prepared();
    const size = [cols - 6, rows - 5] as const;
    const cut = (dc: number, dr: number) => {
      const at = { col: corner.col + dc, row: corner.row + dr };
      const found = planPart(lattice, at, ...size, (b) => blocks.get(blockKey(b)))!;
      /** Hügel, Küste und Flüsse je Feld des Gitters, ohne den Rand des Plans. */
      const fields = new Map<string, unknown>();
      const rivers = new Set(found.rivers);
      const coast = new Map(found.coast?.map((c) => [fieldKey(c.col, c.row), c.ground]));
      found.hills.forEach((hill, f) => {
        const [col, row] = [f % size[0], Math.floor(f / size[0])];
        const under = fieldUnder(at, col, row);
        const edges = [0, 1, 2, 3, 4, 5].map((d) => rivers.has(fieldEdge(col, row, d)));
        fields.set(fieldKey(under.col, under.row), { hill, ground: coast.get(fieldKey(col, row)), edges });
      });
      return fields;
    };
    // Auch um eine ungerade Zahl von Reihen: Dann stehen andere Reihen des Plans vor.
    const here = cut(0, 0);
    for (const [dc, dr] of [[5, 4], [3, 3], [0, 1]] as const) {
      const there = cut(dc, dr);
      const shared = [...here.keys()].filter((key) => there.has(key));
      expect(shared.length).toBeGreaterThanOrEqual((size[0] - dc - 1) * (size[1] - dr));
      for (const key of shared) expect(there.get(key)).toEqual(here.get(key));
    }
  });

  describe.each([null, ...Object.keys(homes).slice(0, 1)])('Regler, Heimatland %s', (name) => {
    const home = name === null ? null : [countryId(name)];
    const at = (density: number): Settings => ({ home, hillDensity: density, riverDensity: density });
    const made = new Map<number, ReturnType<typeof previewBlocks>>();
    const blocksAt = async (density: number) => {
      const { services } = await prepared();
      if (!made.has(density)) made.set(density, previewBlocks(lattice, range, services, at(density)));
      return (await made.get(density)!).blocks;
    };
    const finish = async (density: number, first: Field, width: number, height: number) => {
      const { services } = await prepared();
      const blocks = await blocksAt(density);
      const part = planPart(lattice, first, width, height, (b) => blocks.get(blockKey(b)))!;
      const data = await dataFor(services, part, width !== cols || home !== null);
      return { blocks, plan: finishPlan(data, { ...DEFAULT_OPTIONS, ...at(density) }, part, allLands()).plan };
    };

    test('Vorschau und fertiger Plan zeigen dieselben Hügel und Flüsse, mehr Prozent nie weniger davon', async () => {
      const found: (readonly [number, number])[] = [];
      const hillCounts: number[] = [];
      for (const density of [0, 0.5, 1, 2]) {
        const { blocks, plan } = await finish(density, corner, cols, rows);
        const live = new Set<string>();
        const hills = plan.terrain.flatMap((terrain, f) => {
          const field = { col: f % cols, row: Math.floor(f / cols) };
          const { under, block } = blockUnder(blocks, field.col, field.row);
          for (let d = 0; d < 6; d++) {
            const edge = fieldEdge(field.col, field.row, d);
            const inside = edgeFields(edge).every((n) => inBoard(cols, rows, n.col, n.row));
            if (inside && block.rivers.includes(fieldEdge(under.col, under.row, d))) live.add(edge);
          }
          const shown = block.terrain[indexInBlock(under)]!;
          return isWater(terrain) !== isWater(shown) ? [] : [[terrain === 'hill', shown === 'hill'] as const];
        });
        expect(hills.filter(([inPlan, inPreview]) => inPlan !== inPreview)).toEqual([]);
        const differ = [...live].filter((e) => !plan.rivers.has(e)).concat([...plan.rivers].filter((e) => !live.has(e)));
        // Nah dran zieht der fertige Plan einzelne Küstenfelder anders, am Wasser liegt kein Fluss.
        expect(differ.filter((e) => sameGround(plan, blocks, e))).toEqual([]);
        found.push([plan.rivers.size, differ.length]);
        hillCounts.push(plan.terrain.filter((t) => t === 'hill').length);
      }
      expect(found).toEqual(sliders);
      const amounts = found.map(([count]) => count);
      expect([amounts[0], hillCounts[0]]).toEqual([0, 0]);
      expect(amounts).toEqual(amounts.toSorted((a, b) => a - b));
      expect(hillCounts).toEqual(hillCounts.toSorted((a, b) => a - b));
    });

    test.each([0.5, 2])('verschobener Plan zeigt bei Menge %d dieselben Hügel und Flüsse', async (density) => {
      const size = [cols - 6, rows - 5] as const;
      const cut = async (dc: number, dr: number) => {
        const first = { col: corner.col + dc, row: corner.row + dr };
        const { plan } = await finish(density, first, ...size);
        return new Map(
          plan.terrain.map((terrain, f) => {
            const [col, row] = [f % size[0], Math.floor(f / size[0])];
            const under = fieldUnder(first, col, row);
            const edges = neighbors(col, row).map((n, d) =>
              inBoard(...size, n.col, n.row)
                ? { river: plan.rivers.has(fieldEdge(col, row, d)), wet: isWater(plan.terrain[n.row * size[0] + n.col]!) }
                : null,
            );
            return [fieldKey(under.col, under.row), { terrain, edges }] as const;
          }),
        );
      };
      const here = await cut(0, 0);
      // Der kleinste Plan hätte bei drei Feldern kaum noch gemeinsame Fläche.
      const shift = cols > 20 ? 3 : 1;
      const there = await cut(shift, shift);
      let compared = 0;
      for (const [key, a] of here) {
        const b = there.get(key);
        // Nah dran zieht der fertige Plan die Küste nach dem Ausschnitt, das gilt auch bei 100 %.
        if (!b || (!far && isWater(a.terrain) !== isWater(b.terrain))) continue;
        expect(b.terrain).toBe(a.terrain);
        a.edges.forEach((edge, d) => {
          const other = b.edges[d];
          if (!edge || !other || (!far && edge.wet !== other.wet)) return;
          expect(other.river).toBe(edge.river);
          compared++;
        });
      }
      expect(compared).toBeGreaterThan(size[0] * size[1]);
    });

    // Weiter draußen entscheidet der Rang der Flussliste.
    test.skipIf(far)('bei 50 % endet kein Fluss neu im Leeren, und kein Ring bleibt allein stehen', async () => {
      const riversAt = async (density: number) => new Set([...(await blocksAt(density)).values()].flatMap((b) => b.rivers));
      const [all, left] = [await riversAt(1), await riversAt(0.5)];
      const keyOf = ({ col, row }: Field) => fieldKey(col, row);
      const wet = new Set([...(await blocksAt(1)).values()].flatMap((b) => b.terrain.flatMap((t, i) => (isWater(t) ? [keyOf(fieldInBlock(b, i))] : []))));
      const isInside = (f: Field) => {
        const { x, y } = blockOf(f);
        return x >= range.from.x && x <= range.to.x && y >= range.from.y && y <= range.to.y;
      };
      const next = (edges: ReadonlySet<EdgeKey>, v: VertexKey) => vertexNeighbors(v).filter((n) => edges.has(edgeBetween(v, n)));
      /** Hier geht es im Wasser oder außerhalb der Blöcke weiter. */
      const isOpen = (v: VertexKey) => vertexFields(v).some((f) => !isInside(f) || wet.has(keyOf(f)));
      const corners = new Set([...left].flatMap(edgeVertices));
      expect([...corners].filter((v) => !isOpen(v) && next(left, v).length === 1 && next(all, v).length > 1)).toEqual([]);
      const seen = new Set<VertexKey>();
      for (const start of corners) {
        if (seen.has(start)) continue;
        const piece = new Set([start]);
        for (const v of piece) for (const n of next(left, v)) piece.add(n);
        for (const v of piece) seen.add(v);
        const edges = [...piece].reduce((sum, v) => sum + next(left, v).length, 0) / 2;
        // 48 Kanten sind die Mindestlänge bei 50 %.
        if (![...piece].some(isOpen)) expect(edges).toBeGreaterThanOrEqual(48);
      }
    });

    test('jeder Block ist gleich, egal wo der Regler vorher stand', async () => {
      const { store, fill } = await prepared();
      const map = await mapOf(store, id);
      const homeland = home && { home, countries: new CountryMap(lattice, allLands()) };
      const ids = [...blocksOf(range)];
      for (const density of [2, 0.5, 1, 0.5, 0, 2]) {
        map.setDensity({ hillDensity: density, riverDensity: density });
        await fill(map, ids, homeland);
        const blocks = await blocksAt(density);
        for (const b of ids) expect(map.block(b, homeland)).toEqual(blocks.get(blockKey(b)));
      }
      // Hügel und Flüsse lassen sich einzeln verstellen.
      map.setDensity({ hillDensity: 0, riverDensity: 2 });
      const [none, many] = [await blocksAt(0), await blocksAt(2)];
      for (const b of ids) {
        const block = map.block(b, homeland)!;
        expect(block.hills).toEqual(none.get(blockKey(b))!.hills);
        expect(block.course).toEqual(many.get(blockKey(b))!.course);
      }
    });
  });

  test('keine Hügelgruppe über 15 Felder', async () => {
    const { part, services } = await prepared();
    const dense = await partOf(lattice, corner, cols, rows, services, { hillDensity: 2 });
    for (const { hills } of [part, dense.part]) {
      const { groups } = groupFields(createBoard(cols, rows), (f) => hills[f]!);
      expect(Math.max(0, ...groups.map((g) => g.length))).toBeLessThanOrEqual(MAX_HILL_GROUP);
    }
  });

  test('12 Felder Umkreis genügen für die Hügel, geladen sind 16', async () => {
    const { blocks, store } = await prepared();
    const { heightZoom } = await mapOf(store, id);
    const reliefs = new Map<string, ReturnType<typeof blockRelief>>();
    const reliefAt = (col: number, row: number) => {
      const b = blockOf({ col, row });
      let relief = reliefs.get(blockKey(b));
      if (!relief) {
        const tiles = new Map(tilesIn(blockRect(lattice, b), heightZoom).map((t) => [`${t.x},${t.y}`, store.heights(t)]));
        relief = blockRelief(lattice, b, heightZoom, (x, y) => tiles.get(`${x},${y}`) ?? null);
        reliefs.set(blockKey(b), relief);
      }
      return relief[indexInBlock({ col, row })]!;
    };
    for (const block of blocks.values()) {
      const [left, top] = [block.x * BLOCK, block.y * BLOCK];
      const near = (at: number, from: number) => at >= from - 12 && at < from + BLOCK + 12;
      const map = new HillMap(
        (col, row) => (near(col, left) && near(row, top) ? reliefAt(col, row) : { height: NaN, range: 0, floor: NaN, land: false }),
        (row) => metersAt(lattice, row),
      );
      const hills = block.hills.map((_, i) => fieldInBlock(block, i)).map(({ col, row }) => map.isHill(col, row));
      expect(hills).toEqual(block.hills);
    }
  });
}
