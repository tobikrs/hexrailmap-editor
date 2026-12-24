/**
 * Preview and finished plan of a region from the test data. One test file per region, so that they run side
 * by side.
 */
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

/** Map of a region entirely without preview control, for any order. */
async function mapOf(tiles: LiveTiles, id: string): Promise<LiveMap> {
  const { lattice } = PREVIEWS.find((p) => p.id === id)!;
  const wanted = needs(lattice);
  return new LiveMap(lattice, tiles, {
    lands: wanted.lands ? allLands() : null,
    rivers: wanted.rivers ? await listedRivers() : null,
  });
}

interface Expected {
  /** For the region the map data of the finished plan are present too. */
  hasPlan: boolean;
  /**
   * Per home country: border edges in the finished plan and how many of them, or in addition, differ in the
   * preview.
   */
  homes: Readonly<Record<string, readonly [borders: number, differ: number]>>;
  /**
   * River edges in the finished plan at 0, 50, 100 and 200 % and how many of them, or in addition, differ in
   * the preview; the same without and with the first home country.
   */
  sliders: readonly (readonly [rivers: number, differ: number])[];
  /** The preview shows at least this many river edges. */
  rivers?: number;
  /** At most this share of the fields changes between water and land close up. */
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
    /** Waits until the tile store has everything for these blocks. */
    const fill = async (map: LiveMap, ids: readonly BlockId[], homeland: Homeland | null = null) => {
      while (ids.filter((b) => !map.block(b, homeland)).length > 0) await new Promise<void>((resolve) => (wake = resolve));
    };
    return { services, part, blocks, store, fill };
  }

  const dataFor = async (services: Services, part: PlanPart, fewPlaces = false): Promise<GeoData> => {
    if (hasPlan) {
      const countries = countriesIn(allLands(), part.frame);
      // Smaller excerpts have fewer places and would otherwise ask for tiles that are not stored.
      if (fewPlaces) return loadGeoData(part.frame, services, { countries, heights: false, finerLevels: 0 });
      return loadPlanData(part.frame, services, { countries });
    }
    // Without places and waters: far out, water, hills and rivers come from the preview alone.
    return {
      cols: part.frame.cols, rows: part.frame.rows, metersPerField: frame.metersPerField, water: [], waterways: [], largeRivers: null,
      settlements: [], ferries: [], elevation: null, countries: countriesIn(allLands(), part.frame), borders: [],
    };
  };
  const blockUnder = (blocks: ReadonlyMap<string, Block>, col: number, row: number) => {
    const under = fieldUnder(corner, col, row);
    return { under, block: blocks.get(blockKey(blockOf(under)))! };
  };

  test('every block is the same, no matter in which order and from which excerpt', async () => {
    const { blocks, store, fill } = await prepared();
    const ids = [...blocksOf(range)];
    await fill(await mapOf(store, id), ids);
    // Backwards, and every third block all alone on a fresh map.
    const backwards = await mapOf(store, id);
    for (const b of ids.toReversed()) expect(backwards.block(b)).toEqual(blocks.get(blockKey(b)));
    for (const b of ids.filter((_, i) => i % 3 === 0)) {
      expect((await mapOf(store, id)).block(b)).toEqual(blocks.get(blockKey(b)));
    }
  });

  test('tiles in any order change nothing', async () => {
    const { blocks, services } = await prepared();
    // Every answer comes delayed, those asked first come last.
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

  test('the finished plan matches the preview', async () => {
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
    // River edges only change where the finished plan draws the coast differently close up.
    const changed = [...visible].filter((e) => !plan.rivers.has(e)).concat([...plan.rivers].filter((e) => !visible.has(e)));
    expect(visible.size).toBeGreaterThanOrEqual(rivers);
    expect(changed.filter((e) => sameGround(plan, blocks, e))).toEqual([]);
    if (far) expect(changed).toEqual([]);
  });

  describe.each(Object.entries(homes))('with home country %s', (name, [borderCount, differCount]) => {
    const home = [countryId(name)];
    const prepareHome = async () => {
      const { services } = await prepared();
      const { blocks } = await previewBlocks(lattice, range, services, { home });
      return { services, blocks };
    };
    let made: ReturnType<typeof prepareHome> | null = null;
    const atHome = () => (made ??= prepareHome());
    /** Finished plan with the first field at `at`. */
    const planAt = async (at: Field, width: number, height: number): Promise<Plan> => {
      const { services, blocks } = await atHome();
      const part = planPart(lattice, at, width, height, (b) => blocks.get(blockKey(b)))!;
      return finishPlan(await dataFor(services, part, true), { ...DEFAULT_OPTIONS, home }, part, allLands()).plan;
    };

    test('preview and finished plan have the same border edges and hills', async () => {
      const { blocks } = await atHome();
      const plan = await planAt(corner, cols, rows);
      const live = previewBorders(corner, cols, rows, blocks);
      expect(plan.borders.size).toBe(borderCount);
      const liveAt = ({ col, row }: Field) => {
        const { under, block } = blockUnder(blocks, col, row);
        return block.terrain[indexInBlock(under)]!;
      };
      // Only where the plan draws the coast differently close up may edges differ, because none lies on
      // water.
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

    // Only with the first country: a small part of the plan has too few places and would ask for tiles that
    // are not stored.
    if (hasPlan && name === Object.keys(homes)[0]) {
      test('the plan worker computes with the same home country', async () => {
        const { blocks, services } = await atHome();
        const part = planPart(lattice, corner, cols, rows, (b) => blocks.get(blockKey(b)))!;
        const lands = async () => allLands();
        const { plan } = await makePlan(part, { ...DEFAULT_OPTIONS, home }, services, lands);
        expect(plan.borders).toEqual((await planAt(corner, cols, rows)).borders);
        expect(plan.sources).toContain(BORDER_SOURCE);
        // Without a home country neither borders nor their source.
        const open = (await makePlan(part, DEFAULT_OPTIONS, services, lands)).plan;
        expect(open.borders.size).toBe(0);
        expect(open.sources).not.toContain(BORDER_SOURCE);
      });
    }

    test('shifted, land, border and hills stay the same on the common area', async () => {
      const size = [cols - 6, rows - 5] as const;
      const cut = async (dc: number, dr: number) => {
        const at = { col: corner.col + dc, row: corner.row + dr };
        const plan = await planAt(at, ...size);
        const owner = new Map(countriesIn(allLands(), frameAt(lattice, at, ...size)).flatMap((c) => c.fields.map((f) => [f, c.id] as const)));
        return new Map(
          plan.terrain.map((terrain, f) => {
            const [col, row] = [f % size[0], Math.floor(f / size[0])];
            const under = fieldUnder(at, col, row);
            // At the edge of the plan only what lies in the frame in both excerpts counts.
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
          // Close up the finished plan draws the coast according to the excerpt, which applies without a home
          // country too.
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

    test('every block is the same, no matter which home country applied before', async () => {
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
        // Without a home country there is neither abroad nor borders.
        expect(map.block(b)).toEqual(plain.get(blockKey(b)));
        expect(map.block(b)).toMatchObject({ abroad: null, borders: [] });
      }
    });
  });

  /** Both fields at the edge are the same in plan and preview. */
  const sameGround = (plan: Plan, blocks: ReadonlyMap<string, Block>, edge: string) =>
    edgeFields(edge).every(({ col, row }) => {
      const { under, block } = blockUnder(blocks, col, row);
      return plan.terrain[row * cols + col] === block.terrain[indexInBlock(under)];
    });

  test('a shifted plan shows the same on the common area', async () => {
    const { blocks } = await prepared();
    const size = [cols - 6, rows - 5] as const;
    const cut = (dc: number, dr: number) => {
      const at = { col: corner.col + dc, row: corner.row + dr };
      const found = planPart(lattice, at, ...size, (b) => blocks.get(blockKey(b)))!;
      /** Hills, coast and rivers per field of the grid, without the rim of the plan. */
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
    // Also by an odd number of rows: then other rows of the plan protrude.
    const here = cut(0, 0);
    for (const [dc, dr] of [[5, 4], [3, 3], [0, 1]] as const) {
      const there = cut(dc, dr);
      const shared = [...here.keys()].filter((key) => there.has(key));
      expect(shared.length).toBeGreaterThanOrEqual((size[0] - dc - 1) * (size[1] - dr));
      for (const key of shared) expect(there.get(key)).toEqual(here.get(key));
    }
  });

  describe.each([null, ...Object.keys(homes).slice(0, 1)])('sliders, home country %s', (name) => {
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

    test('preview and finished plan show the same hills and rivers, more percent never fewer of them', async () => {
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
        // Close up the finished plan draws single coast fields differently, no river lies on water.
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

    test.each([0.5, 2])('a shifted plan shows the same hills and rivers at amount %d', async (density) => {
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
      // With three fields the smallest plan would have hardly any common area left.
      const shift = cols > 20 ? 3 : 1;
      const there = await cut(shift, shift);
      let compared = 0;
      for (const [key, a] of here) {
        const b = there.get(key);
        // Close up the finished plan draws the coast according to the excerpt, which applies at 100 % too.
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

    // Further out the rank in the river list decides.
    test.skipIf(far)('at 50 % no river newly ends in the void, and no ring stands alone', async () => {
      const riversAt = async (density: number) => new Set([...(await blocksAt(density)).values()].flatMap((b) => b.rivers));
      const [all, left] = [await riversAt(1), await riversAt(0.5)];
      const keyOf = ({ col, row }: Field) => fieldKey(col, row);
      const wet = new Set([...(await blocksAt(1)).values()].flatMap((b) => b.terrain.flatMap((t, i) => (isWater(t) ? [keyOf(fieldInBlock(b, i))] : []))));
      const isInside = (f: Field) => {
        const { x, y } = blockOf(f);
        return x >= range.from.x && x <= range.to.x && y >= range.from.y && y <= range.to.y;
      };
      const next = (edges: ReadonlySet<EdgeKey>, v: VertexKey) => vertexNeighbors(v).filter((n) => edges.has(edgeBetween(v, n)));
      /** Here it continues in the water or outside the blocks. */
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
        // 48 edges are the minimum length at 50 %.
        if (![...piece].some(isOpen)) expect(edges).toBeGreaterThanOrEqual(48);
      }
    });

    test('every block is the same, no matter where the slider was before', async () => {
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
      // Hills and rivers can be adjusted separately.
      map.setDensity({ hillDensity: 0, riverDensity: 2 });
      const [none, many] = [await blocksAt(0), await blocksAt(2)];
      for (const b of ids) {
        const block = map.block(b, homeland)!;
        expect(block.hills).toEqual(none.get(blockKey(b))!.hills);
        expect(block.course).toEqual(many.get(blockKey(b))!.course);
      }
    });
  });

  test('no hill group above 15 fields', async () => {
    const { part, services } = await prepared();
    const dense = await partOf(lattice, corner, cols, rows, services, { hillDensity: 2 });
    for (const { hills } of [part, dense.part]) {
      const { groups } = groupFields(createBoard(cols, rows), (f) => hills[f]!);
      expect(Math.max(0, ...groups.map((g) => g.length))).toBeLessThanOrEqual(MAX_HILL_GROUP);
    }
  });

  test('a radius of 12 fields is enough for the hills, 16 are loaded', async () => {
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
