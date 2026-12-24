/** Gitter, Kachelspeicher und Steuerung der Vorschau, ohne Kartendaten. */
import { describe, expect, test, vi } from 'vitest';
import { allLands, countryId } from '../../scripts/vorschau-daten.ts';
import { boardSize, fieldAt, fieldCenter, fieldDistance, neighbors } from '../../src/core/hex.ts';
import type { ListedRiver } from '../../src/geo/large-rivers.ts';
import { COAST_FROM } from '../../src/geo/live/coast.ts';
import {
  BLOCK,
  blockRect,
  blocksIn,
  blocksOf,
  cornerFor,
  fieldUnder,
  frameAt,
  latticeAt,
  latticeOfPlan,
  stepFor,
  ZOOM_FACTOR,
  type Lattice,
} from '../../src/geo/live/grid.ts';
import type { Lands } from '../../src/geo/live/lands.ts';
import { LiveMap, type LiveTiles } from '../../src/geo/live/live-map.ts';
import { planBlocks } from '../../src/geo/live/plan.ts';
import { Preview } from '../../src/geo/live/preview.ts';
import { TileStore } from '../../src/geo/live/tile-store.ts';
import { serveLive, type LivePort } from '../../src/geo/live/worker.ts';
import { ELEVATION_URL, TILEJSON_URL, type Services } from '../../src/geo/load.ts';
import { lonLatToWorld, nominalKm, projectionOf, toWorld, type Frame } from '../../src/geo/mercator.ts';

const TEMPLATE = 'https://karten.test/{z}/{x}/{y}';
const tilejson = new TextEncoder().encode(JSON.stringify({ tiles: [TEMPLATE] }));
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

/** Kartendienst, der erst auf Ansage antwortet. */
function slowServices() {
  const asked: string[] = [];
  const answers = new Map<string, { resolve: (bytes: Uint8Array | null) => void; reject: (error: Error) => void }>();
  const services: Services = {
    decodePng: async () => new Uint8Array(256 * 256 * 4),
    get(url) {
      if (url === TILEJSON_URL) return Promise.resolve(tilejson);
      asked.push(url);
      return new Promise((resolve, reject) => answers.set(url, { resolve, reject }));
    },
  };
  const answer = async (url: string, bytes: Uint8Array | null = new Uint8Array()) => {
    answers.get(url)!.resolve(bytes);
    await settle();
  };
  const fail = async (url: string) => {
    answers.get(url)!.reject(new Error('Netz weg'));
    await settle();
  };
  return { services, asked, answer, fail };
}
const urlOf = (x: number) => `https://karten.test/5/${x}/9`;
const tile = (x: number) => ({ z: 5, x, y: 9 });

describe('Gitter', () => {
  const lattice = latticeAt(stepFor(38));

  test('Zoomstufen liegen einen Faktor 1,41 auseinander, die nächste gewinnt', () => {
    const km = (step: number) => nominalKm(latticeAt(step).worldPerMm);
    for (const wanted of [0.3, 1.2, 6, 38, 106, 213]) {
      const step = stepFor(wanted);
      expect(km(step) / wanted).toBeLessThanOrEqual(Math.sqrt(ZOOM_FACTOR) + 1e-9);
      expect(wanted / km(step)).toBeLessThanOrEqual(Math.sqrt(ZOOM_FACTOR) + 1e-9);
      expect(km(step) / km(step + 1)).toBeCloseTo(ZOOM_FACTOR);
    }
  });

  test.each([[32, 24], [22, 34], [9, 1]])('Plan mit %i × %i Feldern liegt deckungsgleich auf dem Gitter', (cols, rows) => {
    // Auch in ungeraden Reihen und westlich der Datumsgrenze.
    for (const corner of [{ col: 5, row: 208 }, { col: 5, row: 209 }, { col: -3, row: 193 }]) {
      const frame = frameAt(lattice, corner, cols, rows);
      const plan = projectionOf(frame);
      for (const [col, row] of [[0, 0], [cols - 1, 0], [0, rows - 1], [cols - 1, rows - 1], [-1, -1]] as const) {
        const under = fieldUnder(corner, col, row);
        const a = toWorld(plan, fieldCenter(col, row));
        const b = toWorld(lattice, fieldCenter(under.col, under.row));
        expect(Math.hypot(a.x - b.x, a.y - b.y) / lattice.worldPerMm).toBeLessThan(1e-4);
      }
      const { from, to } = planBlocks(corner, cols, rows);
      for (let row = -2; row < rows + 2; row++) for (const col of [-2, cols + 1]) {
        const under = fieldUnder(corner, col, row);
        expect(under.col).toBeGreaterThanOrEqual(from.x * BLOCK);
        expect(under.col).toBeLessThan((to.x + 1) * BLOCK);
        expect(under.row).toBeGreaterThanOrEqual(from.y * BLOCK);
        expect(under.row).toBeLessThan((to.y + 1) * BLOCK);
      }
    }
  });

  test('Ausschnitt rückt höchstens ein halbes Feld weit ein', () => {
    const size = boardSize(22, 34);
    for (const [lon, lat] of [[10, 53.5], [10.13, 53.61], [-58.4, -34.6]] as const) {
      const middle = lonLatToWorld(lon, lat);
      const corner = cornerFor(lattice, middle, 22, 34);
      const wanted = { x: middle.x / lattice.worldPerMm - size.width / 2 + 6, y: middle.y / lattice.worldPerMm - size.height / 2 + fieldCenter(0, 0).y };
      expect(fieldAt(wanted)).toEqual(corner);
      const got = frameAt(lattice, corner, 22, 34);
      const moved = lonLatToWorld(got.lon, got.lat);
      expect(Math.hypot(moved.x - middle.x, moved.y - middle.y) / lattice.worldPerMm).toBeLessThan(7);
    }
  });

  test('vorhandener Plan bekommt ein eigenes Gitter an seiner Stelle', () => {
    const frame: Frame = { lat: 53.55, lon: 10, metersPerField: 1234, cols: 22, rows: 34 };
    const again = frameAt(latticeOfPlan(frame), { col: 0, row: 0 }, 22, 34);
    expect(again.lat).toBeCloseTo(frame.lat, 9);
    expect(again.lon).toBeCloseTo(frame.lon, 9);
    expect(again.metersPerField).toBeCloseTo(frame.metersPerField, 6);
  });

  test('findet genau die Blöcke, die eine Fläche berühren', () => {
    const rect = blockRect(lattice, { x: 3, y: -2 });
    const dot = { left: (rect.left + rect.right) / 2, right: (rect.left + rect.right) / 2, top: (rect.top + rect.bottom) / 2, bottom: (rect.top + rect.bottom) / 2 };
    expect([...blocksOf(blocksIn(lattice, dot))]).toEqual([{ x: 3, y: -2 }]);
    const found = [...blocksOf(blocksIn(lattice, blockRect(lattice, { x: 3, y: -2 }, 1)))];
    expect(found).toEqual(expect.arrayContaining([{ x: 2, y: -3 }, { x: 4, y: -1 }]));
  });
});

describe('Kachelspeicher', () => {
  test('lädt jede Kachel einmal, höchstens sechs zugleich, die wichtigste zuerst', async () => {
    const { services, asked, answer } = slowServices();
    const store = new TileStore(services);
    for (let round = 0; round < 3; round++) for (let x = 0; x < 9; x++) expect(store.map(tile(x))).toBeUndefined();
    await settle();
    expect(asked).toEqual([0, 1, 2, 3, 4, 5].map(urlOf));
    expect(store.stats).toMatchObject({ open: 9, failed: 0 });
    await answer(urlOf(2));
    expect(asked).toHaveLength(7);
    expect(store.map(tile(2))).toMatchObject({ water: [], rivers: [] });
    // Hinter der Datumsgrenze liegt dieselbe Kachel.
    expect(store.map(tile(2 + 2 ** 5))).toBe(store.map(tile(2)));
  });

  test('neuer Ausschnitt verwirft, was noch wartet', async () => {
    const { services, asked, answer } = slowServices();
    const store = new TileStore(services);
    for (let x = 0; x < 20; x++) store.map(tile(x));
    await settle();
    store.focus();
    store.map(tile(25));
    store.map(tile(7));
    for (let x = 0; x < 6; x++) await answer(urlOf(x));
    // Die sechs laufenden kommen an, die vierzehn wartenden werden nie abgerufen.
    expect(asked).toEqual([0, 1, 2, 3, 4, 5, 25, 7].map(urlOf));
  });

  test('versucht es zweimal, meldet den Ausfall und beginnt beim nächsten Ausschnitt neu', async () => {
    const { services, asked, answer, fail } = slowServices();
    const onChange = vi.fn();
    const store = new TileStore(services, onChange);
    store.map(tile(1));
    await settle();
    await fail(urlOf(1));
    expect(onChange).not.toHaveBeenCalled();
    await fail(urlOf(1));
    expect(onChange).toHaveBeenCalledOnce();
    expect(store.stats.failed).toBe(1);
    expect(store.map(tile(1))).toBeUndefined();
    await settle();
    expect(asked).toHaveLength(2);
    store.focus();
    store.map(tile(1));
    await settle();
    await answer(urlOf(1));
    expect(store.map(tile(1))).toBeDefined();
    expect(store.stats.failed).toBe(0);
  });

  test('a request from the previous view that fails late does not count against the new view', async () => {
    const { services, asked, answer, fail } = slowServices();
    const onChange = vi.fn();
    const store = new TileStore(services, onChange);
    store.map(tile(1));
    await settle();
    await fail(urlOf(1));
    // The second attempt is still running when the view changes.
    store.focus();
    expect(store.map(tile(1))).toBeUndefined();
    await fail(urlOf(1));
    expect(store.stats.failed).toBe(0);
    expect(onChange).toHaveBeenCalledOnce();
    // The new view asks again and has two attempts of its own.
    store.map(tile(1));
    await settle();
    expect(asked).toHaveLength(3);
    await answer(urlOf(1));
    expect(store.map(tile(1))).toBeDefined();
  });

  test('the new view does not inherit the late failure of a file it shares with the previous one', async () => {
    const waiting: ((bytes: Uint8Array | null) => void)[] = [];
    const failing: ((error: Error) => void)[] = [];
    const store = new TileStore({
      decodePng: async () => new Uint8Array(256 * 256 * 4),
      get: (url) =>
        url === TILEJSON_URL
          ? new Promise((resolve, reject) => (waiting.push(resolve), failing.push(reject)))
          : Promise.resolve(new Uint8Array()),
    });
    store.map(tile(1));
    await settle();
    // The tile index gets four attempts. The last one is still running when the view changes.
    for (let attempt = 0; attempt < 3; attempt++) {
      failing[attempt]!(new Error('offline'));
      await settle();
    }
    store.focus();
    // Another tile, but it waits for the same tile index that is still being asked for.
    store.map(tile(2));
    await settle();
    failing[3]!(new Error('offline'));
    await settle();
    expect(store.stats.failed).toBe(0);
    waiting[4]!(tilejson);
    await settle();
    expect(store.map(tile(2))).toBeDefined();
  });

  test('the new view asks again for a tile whose download for the finished plan fails late', async () => {
    const { services, asked, answer, fail } = slowServices();
    const store = new TileStore(services);
    const forPlan = store.get(urlOf(1));
    await fail(urlOf(1));
    store.focus();
    // Same file, so the view waits for the download that is already running.
    store.map(tile(1));
    await settle();
    expect(asked).toHaveLength(2);
    void fail(urlOf(1));
    await expect(forPlan).rejects.toThrow();
    await settle();
    expect(store.stats.failed).toBe(0);
    await answer(urlOf(1));
    expect(store.map(tile(1))).toBeDefined();
  });

  test('fertiger Plan teilt sich die Dateien, wartet aber auf die Vorschau', async () => {
    const { services, asked, answer } = slowServices();
    const store = new TileStore(services);
    for (let x = 0; x < 7; x++) store.map(tile(x));
    const shared = store.get(urlOf(0));
    const own = store.get('https://karten.test/plan');
    const gone = new AbortController();
    const dropped = store.get('https://karten.test/veraltet', gone.signal);
    gone.abort(new Error('veraltet'));
    await expect(dropped).rejects.toThrow('veraltet');
    await settle();
    await answer(urlOf(0), new Uint8Array());
    expect(asked.at(-1)).toBe(urlOf(6));
    await answer(urlOf(1));
    expect(await shared).toEqual(new Uint8Array());
    await settle();
    expect(asked.at(-1)).toBe('https://karten.test/plan');
    await answer('https://karten.test/plan', null);
    expect(await own).toBeNull();
    expect(asked).not.toContain('https://karten.test/veraltet');
    expect(asked.filter((url) => url === urlOf(0))).toHaveLength(1);
  });

  test('fehlende Höhenkachel ist kein Ausfall', async () => {
    const { services, answer } = slowServices();
    const store = new TileStore(services);
    store.heights({ z: 2, x: 1, y: 1 });
    await settle();
    await answer(ELEVATION_URL.replace('{z}/{x}/{y}', '2/1/1'), null);
    expect(store.heights({ z: 2, x: 1, y: 1 })).toBeNull();
    expect(store.stats.failed).toBe(0);
  });
});

/** Karten ohne Wasser und Flüsse; Höhen nach Weltkoordinaten. */
function plainTiles(heightAt: (x: number, y: number) => number, known: (x: number) => boolean = () => true) {
  const asked = new Set<number>();
  const cache = new Map<string, Float32Array>();
  const tiles: LiveTiles = {
    map: () => ({ water: [], rivers: [], lengths: new Map() }),
    heights({ z, x, y }) {
      asked.add(x);
      if (!known(x)) return undefined;
      const key = `${z}/${x}/${y}`;
      let data = cache.get(key);
      if (!data) {
        data = Float32Array.from({ length: 256 * 256 }, (_, i) => heightAt((x + ((i % 256) + 0.5) / 256) / 2 ** z, (y + (Math.floor(i / 256) + 0.5) / 256) / 2 ** z));
        cache.set(key, data);
      }
      return data;
    },
  };
  return { tiles, asked };
}

describe('Rechnung', () => {
  test('ein Block wartet, solange eine Kachel fehlt, und ist danach derselbe', () => {
    const lattice = latticeAt(stepFor(1.2));
    const k = 2 * Math.PI / (9 * 12 * lattice.worldPerMm);
    const heightAt = (x: number, y: number) => 400 + 300 * Math.sin(k * x) * Math.cos(1.3 * k * y);
    const { from } = blocksIn(lattice, { left: 0.53, right: 0.53, top: 0.33, bottom: 0.33 });
    const sources = { lands: null, rivers: null };
    const whole = new LiveMap(lattice, plainTiles(heightAt).tiles, sources).block(from)!;
    expect(whole.hills.filter(Boolean).length).toBeGreaterThan(5);

    // Kacheln kommen einzeln, auch solche, nach denen erst die Hügelregel fragt.
    let ready = new Set<number>();
    const { tiles, asked } = plainTiles(heightAt, (x) => ready.has(x));
    const slow = new LiveMap(lattice, tiles, sources);
    let rounds = 0;
    let block = slow.block(from);
    for (; !block && rounds < 20; rounds++) {
      ready = new Set([...ready, [...asked].find((x) => !ready.has(x))!]);
      block = slow.block(from);
    }
    expect(rounds).toBeGreaterThan(1);
    expect(block).toEqual(whole);
  });

  test('ohne Länderflächen oder Flussliste rechnet sie weit draußen nicht falsch, sondern gar nicht', () => {
    const { tiles } = plainTiles(() => 0);
    expect(() => new LiveMap(latticeAt(stepFor(COAST_FROM * 2)), tiles, { lands: null, rivers: [] })).toThrow(/fehlen/);
    expect(() => new LiveMap(latticeAt(stepFor(4)), tiles, { lands: null, rivers: null })).toThrow(/fehlen/);
  });

  test('Fluss der Liste folgt den Feldecken und geht kurz vor dem Meer bis ans Wasser weiter', () => {
    const lattice = latticeAt(stepFor(27));
    // Von Nürnberg nach Norden; endet rund zwei Felder vor der Ostseeküste.
    const points = [lonLatToWorld(12.1, 49.5), lonLatToWorld(12.1, 53.75)];
    const river: ListedRiver = { rank: 1, name: 'Testfluss', points, total: 1 };
    const map = new LiveMap(lattice, plainTiles(() => 10).tiles, { lands: allLands(), rivers: [river] });
    const range = blocksIn(lattice, { left: points[0]!.x, right: points[0]!.x, top: lonLatToWorld(0, 55).y, bottom: points[0]!.y });
    const blocks = [...blocksOf({ from: { x: range.from.x - 1, y: range.from.y }, to: { x: range.to.x + 1, y: range.to.y } })].map((b) => map.block(b)!);
    const edges = new Set(blocks.flatMap((b) => b.rivers));
    const sea = blocks.flatMap((b) => b.terrain.flatMap((t, i) => (t === 'sea' ? [{ col: b.x * BLOCK + (i % BLOCK), row: b.y * BLOCK + Math.floor(i / BLOCK) }] : [])));
    const tops = [...edges].flatMap((e) => e.split('|')).map((v) => v.split(',').map(Number) as [number, number]);
    const top = tops.reduce((a, b) => (b[1] < a[1] ? b : a));
    // Die oberste Ecke des Flusses gehört zu einem Meerfeld.
    const mouth = fieldAt({ x: top[0] * 6, y: top[1] * (fieldCenter(0, 0).y / 2) });
    expect(edges.size).toBeGreaterThan(20);
    expect([mouth, ...neighbors(mouth.col, mouth.row)].some((f) => sea.some((s) => fieldDistance(s, f) === 0))).toBe(true);
  });
});

describe('Steuerung', () => {
  const lattice = latticeAt(stepFor(1.2));
  const at = blocksIn(lattice, { left: 0.53, right: 0.53, top: 0.33, bottom: 0.33 }).from;
  const view = (dx: number) => ({ lattice, from: { x: at.x + dx, y: at.y }, to: { x: at.x + dx + 2, y: at.y + 1 } });
  /** Drei mal zwei Blöcke rund um einen Ort. */
  const viewAt = (lattice: Lattice, lat: number, lon: number) => {
    const { x: left, y: top } = lonLatToWorld(lon, lat);
    const { from } = blocksIn(lattice, { left, right: left, top, bottom: top });
    return { lattice, from: { x: from.x - 1, y: from.y }, to: { x: from.x + 1, y: from.y + 1 } };
  };
  /** Leere Kacheln und ebenes Land. */
  const flat: Services = {
    decodePng: async () => new Uint8Array(256 * 256 * 4).fill(128),
    get: async (url) => (url === TILEJSON_URL ? tilejson : new Uint8Array()),
  };
  function start(services: Services, lands: () => Promise<Lands> = () => Promise.reject(new Error('unnötig'))) {
    const messages: Parameters<LivePort['postMessage']>[0][] = [];
    const port: LivePort = { onmessage: null, postMessage: (message) => messages.push(message) };
    serveLive(port, { services, lands, rivers: async () => [] });
    const post = (data: Parameters<NonNullable<LivePort['onmessage']>>[0]['data']) => port.onmessage!({ data } as never);
    const blocks = () => messages.flatMap((m) => (m.type === 'block' ? [m.block.x - at.x] : []));
    const state = () => messages.findLast((m) => m.type === 'state');
    return { post, messages, blocks, state };
  }

  test('schickt jeden Block einmal, von der Mitte nach außen, und meldet, wenn alles da ist', async () => {
    const { post, blocks, state } = start(flat);
    post({ type: 'show', view: view(0) });
    await vi.waitFor(() => expect(state()).toMatchObject({ missing: 0, error: null }));
    expect(blocks().slice(0, 2)).toEqual([1, 1]);
    expect(blocks().toSorted()).toEqual([0, 0, 1, 1, 2, 2]);
    // Beim Verschieben kommt nur der neue Rand dazu.
    post({ type: 'show', view: view(1) });
    await vi.waitFor(() => expect(blocks()).toHaveLength(8));
    expect(blocks().slice(6)).toEqual([3, 3]);
    post({ type: 'forget', lattice: lattice.id, blocks: [`${at.x + 1},${at.y}`] });
    await vi.waitFor(() => expect(blocks()).toHaveLength(9));
    post({ type: 'forget', lattice: lattice.id });
    await vi.waitFor(() => expect(blocks()).toHaveLength(15));
  });

  test('meldet fehlende Kacheln statt ewig zu warten', async () => {
    let broken = true;
    const { post, blocks, state } = start({
      ...flat,
      get: async (url, signal) => {
        if (broken && url !== TILEJSON_URL) throw new Error('Netz weg');
        return flat.get(url, signal);
      },
    });
    post({ type: 'show', view: view(0) });
    await vi.waitFor(() => expect(state()).toMatchObject({ missing: 6, error: expect.stringContaining('nicht laden') }));
    broken = false;
    post({ type: 'show', view: view(0) });
    await vi.waitFor(() => expect(state()).toMatchObject({ missing: 0, error: null }));
    expect(blocks()).toHaveLength(6);
  });

  test('meldet, wenn die Länderflächen fehlen', async () => {
    const send = vi.fn();
    const preview = new Preview({ services: flat, lands: () => Promise.reject(new Error('weg')), send });
    const far = latticeAt(stepFor(100));
    preview.show({ lattice: far, from: { x: 0, y: 0 }, to: { x: 0, y: 0 } });
    await vi.waitFor(() => expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'state', missing: 1, error: expect.any(String) })));
  });

  test('anderes Heimatland: alle sichtbaren Blöcke kommen neu, mit der neuen Grenze', async () => {
    const { post, messages, state } = start(flat, async () => allLands());
    const germany = countryId('Deutschland');
    const view = viewAt(latticeAt(stepFor(1.2)), 47.56, 7.6);
    const shown = () => messages.flatMap((m) => (m.type === 'block' ? [m.block] : [])).slice(-6);
    const count = () => messages.filter((m) => m.type === 'block').length;
    post({ type: 'show', view });
    await vi.waitFor(() => expect(count()).toBe(6));
    // Ohne Heimatland gibt es an der Grenze bei Basel nichts zu sehen.
    expect(shown().every((b) => b.abroad === null && b.borders.length === 0)).toBe(true);

    post({ type: 'show', view: { ...view, home: [germany] } });
    await vi.waitFor(() => expect(count()).toBe(12));
    const german = shown();
    expect(german.flatMap((b) => b.borders).length).toBeGreaterThan(5);
    // Derselbe Ausschnitt noch einmal schickt nichts.
    post({ type: 'show', view: { ...view, home: [germany] } });
    post({ type: 'show', view: { ...view, home: [countryId('Schweiz')] } });
    await vi.waitFor(() => expect(count()).toBe(18));
    expect(shown().flatMap((b) => b.borders)).not.toEqual(german.flatMap((b) => b.borders));
    post({ type: 'show', view });
    await vi.waitFor(() => expect(count()).toBe(24));
    expect(shown().every((b) => b.abroad === null && b.borders.length === 0)).toBe(true);
    await vi.waitFor(() => expect(state()).toMatchObject({ missing: 0, error: null }));
  });

  test('neue Nummer: Der Empfänger hat alles verworfen, auch auf anderen Zoomstufen', async () => {
    const { post, messages, state } = start(flat);
    const other = viewAt(latticeAt(stepFor(1.7)), 47.56, 7.6);
    const count = () => messages.filter((m) => m.type === 'block').length;
    const settled = (version: number) => vi.waitFor(() => expect(state()).toMatchObject({ version, missing: 0 }));
    post({ type: 'show', view: { ...view(0), version: 1 } });
    await settled(1);
    post({ type: 'show', view: { ...other, version: 1 } });
    await vi.waitFor(() => expect(count()).toBe(12));
    // Auf der anderen Stufe verworfen: Zurück auf der ersten kommt alles neu, mit gleichen Einstellungen.
    post({ type: 'show', view: { ...other, version: 2 } });
    await vi.waitFor(() => expect(count()).toBe(18));
    post({ type: 'show', view: { ...view(0), version: 2 } });
    await vi.waitFor(() => expect(count()).toBe(24));
    // Zwei Wechsel, bevor der Worker dazu kommt, zählen wie einer.
    post({ type: 'show', view: { ...view(0), version: 3 } });
    post({ type: 'show', view: { ...view(0), version: 4 } });
    await settled(4);
    expect(count()).toBe(30);
    expect(messages.slice(-7).every((m) => m.type !== 'countries' && m.version === 4)).toBe(true);
    // Dieselbe Nummer schickt nichts doppelt.
    post({ type: 'show', view: { ...view(0), version: 4 } });
    await settle();
    expect(count()).toBe(30);
  });

  test('ohne Länderflächen gibt es mit Heimatland eine Meldung statt falscher Blöcke', async () => {
    const { post, blocks, state } = start(flat);
    post({ type: 'show', view: { ...view(0), home: ['276'] } });
    await vi.waitFor(() => expect(state()).toMatchObject({ missing: 6, error: expect.any(String) }));
    expect(blocks()).toEqual([]);
  });

  test('nennt die Länder in einem Plan nach Namen', async () => {
    const far = latticeAt(stepFor(11));
    const area = { lattice: far, corner: cornerFor(far, lonLatToWorld(8.2, 46.8), 32, 24), cols: 32, rows: 24 };
    const { post, messages } = start(flat, async () => allLands());
    const answer = (id: number) => messages.find((m) => m.type === 'countries' && m.id === id);
    post({ type: 'countries', id: 7, area });
    await vi.waitFor(() => expect(answer(7)).toBeDefined());
    expect(answer(7)).toMatchObject({
      countries: ['Deutschland', 'Frankreich', 'Italien', 'Liechtenstein', 'Österreich', 'Schweiz'].map((name) => ({ id: countryId(name), name })),
    });

    const broken = start(flat);
    broken.post({ type: 'countries', id: 8, area });
    await vi.waitFor(() => expect(broken.messages).toEqual([{ type: 'countries', id: 8, countries: null }]));
  });
});
