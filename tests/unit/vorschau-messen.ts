/** Vorschau und fertiger Plan einer Gegend aus den Testdaten. Je Gegend eine Testdatei, damit sie nebeneinander laufen. */
import { expect, test } from 'vitest';
import { offlineServices, readBundle } from '../../scripts/node-services.ts';
import { PREVIEWS } from '../../scripts/referenzgegenden.ts';
import { allLands, partOf, previewBlocks, worldAtlas } from '../../scripts/vorschau-daten.ts';
import { edgeFields, fieldEdge, fieldKey, inBoard } from '../../src/core/hex.ts';
import { isWater, type Plan } from '../../src/core/plan.ts';
import { countriesIn } from '../../src/geo/borders.ts';
import { createBoard, groupFields } from '../../src/geo/generate/board.ts';
import { HillMap, MAX_HILL_GROUP } from '../../src/geo/generate/hills.ts';
import { DEFAULT_OPTIONS, type GeoData } from '../../src/geo/generate/types.ts';
import { listedRivers } from '../../src/geo/large-rivers.ts';
import { BLOCK, blockKey, blockOf, blockRect, blocksOf, fieldInBlock, fieldUnder, indexInBlock, metersAt, type BlockId } from '../../src/geo/live/grid.ts';
import { LiveMap, needs, type Block, type LiveTiles } from '../../src/geo/live/live-map.ts';
import { blockRelief } from '../../src/geo/live/measure.ts';
import { finishPlan, loadPlanData, planBlocks, planPart, type PlanPart } from '../../src/geo/live/plan.ts';
import { TileStore } from '../../src/geo/live/tile-store.ts';
import type { Services } from '../../src/geo/load.ts';
import { tilesIn } from '../../src/geo/mercator.ts';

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

/** `hasPlan`: Für die Gegend liegen auch die Daten des fertigen Plans vor. */
export function testPreview(id: string, hasPlan: boolean): void {
  const { lattice, corner, cols, rows, frame } = PREVIEWS.find((p) => p.id === id)!;
  const range = planBlocks(corner, cols, rows);
  const far = needs(lattice).lands;

  let ready: ReturnType<typeof prepare> | null = null;
  const prepared = () => (ready ??= prepare());
  async function prepare() {
    const files = new Map([...(hasPlan ? await bundle(`${id}.kacheln`) : []), ...(await bundle(`${id}.vorschau`))]);
    const services = offlineServices(files);
    const { part, blocks } = await partOf(lattice, corner, cols, rows, services);
    let wake = () => {};
    const store = new TileStore(services, () => wake());
    /** Wartet, bis der Kachelspeicher alles für diese Blöcke hat. */
    const fill = async (map: LiveMap, ids: readonly BlockId[]) => {
      while (ids.filter((b) => !map.block(b)).length > 0) await new Promise<void>((resolve) => (wake = resolve));
    };
    return { services, part, blocks, store, fill };
  }

  const dataFor = async (services: Services, part: PlanPart): Promise<GeoData> => {
    if (hasPlan) {
      return loadPlanData(part.frame, services, { countries: countriesIn(worldAtlas, part.frame) });
    }
    // Ohne Orte und Gewässer: Weit draußen kommen Wasser, Hügel und Flüsse allein aus der Vorschau.
    return {
      cols, rows, metersPerField: frame.metersPerField, water: [], waterways: [], largeRivers: null,
      settlements: [], ferries: [], elevation: null, countries: [], borders: [],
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
    expect(wet).toBeLessThanOrEqual(far ? 0 : 0.04 * plan.terrain.length);
    expect(hills).toBe(0);
    // Flusskanten ändern sich nur, wo der fertige Plan die Küste nah dran anders zieht.
    const changed = [...visible].filter((e) => !plan.rivers.has(e)).concat([...plan.rivers].filter((e) => !visible.has(e)));
    expect(visible.size).toBeGreaterThan(50);
    expect(changed.filter((e) => sameGround(plan, blocks, e))).toEqual([]);
    if (far) expect(changed).toEqual([]);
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
      expect(shared.length).toBeGreaterThan(200);
      for (const key of shared) expect(there.get(key)).toEqual(here.get(key));
    }
  });

  test('keine Hügelgruppe über 15 Felder', async () => {
    const { part } = await prepared();
    const { groups } = groupFields(createBoard(cols, rows), (f) => part.hills[f]!);
    expect(Math.max(0, ...groups.map((g) => g.length))).toBeLessThanOrEqual(MAX_HILL_GROUP);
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
