/** Kamera des Kartenmodus: Schieben, Zoom, Einrücken und Umrechnung. */
import { describe, expect, test } from 'vitest';
import { boardSize, fieldCenter, HEX_MM, type Field, type Point } from '../../src/core/hex.ts';
import { blockRect, cornerFor, fieldUnder, frameAt, latticeAt, latticeOfPlan, middleOf, stepFor } from '../../src/geo/live/grid.ts';
import { lonLatToWorld, nominalKm, type Frame } from '../../src/geo/mercator.ts';
import { excerptKey, excerptOfFrame, fitFrame, MapCamera, type Excerpt } from '../../src/ui/map-camera.ts';
import { wheelSource } from '../../src/ui/wheel.ts';

const SCREEN = { width: 1600, height: 1000 };
const INSETS = { top: 100, right: 50, bottom: 80, left: 50 };
const LANDSCAPE = [32, 24] as const;
const PORTRAIT = [22, 34] as const;
const STEP = stepFor(6);
const CROOKED: Frame = { lat: 53.55, lon: 10, metersPerField: 1234, cols: 22, rows: 34 };

const boxOf = (cols: number, rows: number, screen = SCREEN) => fitFrame(screen, INSETS, cols, rows);
const near = (lon: number, lat: number, step = STEP, [cols, rows]: readonly [number, number] = LANDSCAPE): Excerpt => {
  const lattice = latticeAt(step);
  return { lattice, corner: cornerFor(lattice, lonLatToWorld(lon, lat), cols, rows) };
};
const HAMBURG = near(10, 53.5);

function open(start: Excerpt = HAMBURG, [cols, rows]: readonly [number, number] = LANDSCAPE, calm = false) {
  const camera = new MapCamera({ cols, rows, box: boxOf(cols, rows), start, calm });
  const box = boxOf(cols, rows);
  return { camera, middle: { x: box.x + box.width / 2, y: box.y + box.height / 2 } };
}

/** Lässt Bilder laufen, bis die Karte steht, und gibt die Zeit zurück. */
function settle(camera: MapCamera, from: number, frame = 16, onFrame: () => void = () => {}): number {
  let now = from;
  while (camera.moving) {
    if (now > from + 20_000) throw new Error('Karte kommt nicht zur Ruhe');
    now += frame;
    camera.update(now);
    onFrame();
  }
  return now;
}

/** Der Rahmen umfasst genau den Ausschnitt. */
function expectAtRest(camera: MapCamera, cols: number, rows: number, box = boxOf(cols, rows)): void {
  expect(camera.moving).toBe(false);
  const placed = camera.planPlacement(camera.excerpt);
  expect(placed.x).toBeCloseTo(box.x, 4);
  expect(placed.y).toBeCloseTo(box.y, 4);
  expect(placed.pxPerMm * boardSize(cols, rows).width).toBeCloseTo(box.width, 4);
}

function expectSameFrame(got: Frame, wanted: Frame): void {
  expect(got.lat).toBeCloseTo(wanted.lat, 9);
  expect(got.lon).toBeCloseTo(wanted.lon, 9);
  expect(got.metersPerField / wanted.metersPerField).toBeCloseTo(1, 9);
}

const fieldsBetween = (camera: MapCamera, a: Point, b: Point): number =>
  Math.hypot(a.x - b.x, a.y - b.y) / (camera.lattice.worldPerMm * HEX_MM);

const mouse = (deltaY: number, more = {}) => ({ deltaX: 0, deltaY, deltaMode: 0, wheelDeltaY: -1.2 * deltaY, ctrlKey: false, metaKey: false, shiftKey: false, ...more });
const touchpad = (deltaX: number, deltaY: number, more = {}) => ({ ...mouse(deltaY, more), deltaX, wheelDeltaY: -3 * deltaY });

describe('Rahmen', () => {
  test.each([LANDSCAPE, PORTRAIT])('%i × %i Felder liegen mittig und so groß wie möglich zwischen den Leisten', (cols, rows) => {
    const box = boxOf(cols, rows);
    const size = boardSize(cols, rows);
    expect(box.width / box.height).toBeCloseTo(size.width / size.height, 9);
    expect(box.x + box.width / 2).toBeCloseTo(800, 9);
    expect(box.y + box.height / 2).toBeCloseTo(510, 9);
    expect(Math.min(1500 - box.width, 820 - box.height)).toBeCloseTo(0, 9);
  });

  test('schmales Fenster begrenzt die Breite, ein winziges lässt einen Rahmen übrig', () => {
    expect(boxOf(32, 24, { width: 500, height: 1000 }).width).toBeCloseTo(400, 9);
    expect(boxOf(32, 24, { width: 50, height: 50 }).width).toBeGreaterThan(0);
  });
});

describe('Vorhandener Plan', () => {
  const lattice = latticeAt(STEP);
  for (const [cols, rows] of [LANDSCAPE, PORTRAIT]) {
    test.each([HAMBURG.corner.row, HAMBURG.corner.row + 1])(`${cols} × ${rows} öffnet ab Reihe %i deckungsgleich auf der Zoomstufe`, (row) => {
      const corner = { col: HAMBURG.corner.col, row };
      const frame = frameAt(lattice, corner, cols, rows);
      const start = excerptOfFrame(frame);
      expect(start).toEqual({ lattice, corner });
      const { camera } = open(start, [cols, rows]);
      expectAtRest(camera, cols, rows);
      const { view } = camera;
      expect(camera.update(5000)).toBe(true);
      for (const now of [5016, 5200, 9000]) expect(camera.update(now)).toBe(false);
      expect(camera.view).toEqual(view);
      expect(camera.excerpt).toEqual(start);
      expectSameFrame(frameAt(camera.excerpt.lattice, camera.excerpt.corner, cols, rows), frame);
    });
  }

  test('krummer Maßstab bekommt sein eigenes Gitter und bleibt stehen', () => {
    const start = excerptOfFrame(CROOKED);
    expect(start).toEqual({ lattice: latticeOfPlan(CROOKED), corner: { col: 0, row: 0 } });
    const { camera } = open(start, PORTRAIT);
    camera.update(1000);
    camera.update(2000);
    expectAtRest(camera, ...PORTRAIT);
    expect(camera.excerpt).toEqual(start);
    expectSameFrame(frameAt(start.lattice, start.corner, 22, 34), CROOKED);
  });

  test('passender Maßstab neben dem Raster zählt nicht als Zoomstufe', () => {
    const frame = frameAt(lattice, HAMBURG.corner, 32, 24);
    expect(excerptOfFrame({ ...frame, lon: frame.lon + 0.01 }).corner).toEqual({ col: 0, row: 0 });
  });

  test('sein Maßstab ersetzt die nächstliegende Zoomstufe', () => {
    const { camera } = open(excerptOfFrame(CROOKED), PORTRAIT);
    const own = stepFor(nominalKm(camera.lattice.worldPerMm));
    camera.zoom(1, null, 0);
    let now = settle(camera, 0);
    expect(camera.lattice).toEqual(latticeAt(own + 1));
    camera.zoom(-2, null, now);
    now = settle(camera, now);
    expect(camera.lattice).toEqual(latticeAt(own - 1));
    camera.zoom(1, null, now);
    settle(camera, now);
    expect(camera.excerpt).toEqual(excerptOfFrame(CROOKED));
  });

  test('außerhalb der Grenzen kommt sein Maßstab zur Leiter dazu', () => {
    const { camera } = open(excerptOfFrame({ ...CROOKED, metersPerField: 40 }), PORTRAIT);
    camera.zoom(-1, null, 0);
    const now = settle(camera, 0);
    expect(camera.lattice).toEqual(latticeAt(stepFor(0.15)));
    camera.zoom(1, null, now);
    settle(camera, now);
    expect(camera.excerpt.corner).toEqual({ col: 0, row: 0 });
  });

  test('ragt er über 85° hinaus, bleibt er trotzdem stehen', () => {
    const { camera } = open(excerptOfFrame({ lat: 84.9, lon: 0, metersPerField: 5000, cols: 32, rows: 24 }));
    const { view, excerpt } = camera;
    camera.dragStart({ x: 0, y: 0 }, 0);
    camera.dragMove({ x: 5, y: 0 }, 10);
    camera.dragEnd(500);
    settle(camera, 500);
    expect(camera.excerpt).toEqual(excerpt);
    expect(camera.view.y).toBeCloseTo(view.y, 12);
  });
});

describe('Ziehen', () => {
  test('verschiebt die Karte 1:1 und rückt mit gehaltener Taste nicht ein', () => {
    const { camera } = open();
    const world = camera.toWorld({ x: 700, y: 400 });
    camera.dragStart({ x: 700, y: 400 }, 0);
    for (const [x, y, now] of [[710, 390, 10], [777, 431, 20], [653, 298, 30]] as const) {
      camera.dragMove({ x, y }, now);
      expect(camera.toScreen(world).x).toBeCloseTo(x, 5);
      expect(camera.toScreen(world).y).toBeCloseTo(y, 5);
    }
    camera.update(31);
    expect(camera.update(5000)).toBe(false);
    expect(camera.moving).toBe(true);
    expect(camera.toScreen(world).x).toBeCloseTo(653, 5);
  });

  test('rückt nach kurzer Ruhe höchstens ein halbes Feld weit ein, ohne Sprung', () => {
    for (const [dx, dy] of [[13, 7], [-31, 22], [205, -118], [8, 90]] as const) {
      const { camera } = open();
      camera.dragStart({ x: 0, y: 0 }, 0);
      camera.dragMove({ x: dx, y: dy }, 10);
      camera.dragEnd(200);
      const { view, excerpt } = camera;
      camera.update(280);
      expect(camera.view).toEqual(view);
      let last: Point = view;
      settle(camera, 280, 8, () => {
        expect(fieldsBetween(camera, camera.view, last)).toBeLessThan(0.1);
        expect(camera.excerpt).toEqual(excerpt);
        last = camera.view;
      });
      expectAtRest(camera, ...LANDSCAPE);
      // Ecken eines Felds liegen 0,58 Feldbreiten von der Mitte entfernt.
      expect(fieldsBetween(camera, camera.view, view)).toBeLessThan(0.578);
    }
  });

  /** Wirft die Karte mit einem Bildpunkt je Millisekunde nach links. */
  function toss(camera: MapCamera): void {
    camera.dragStart({ x: 700, y: 400 }, 0);
    for (let t = 10; t <= 100; t += 10) camera.dragMove({ x: 700 - t, y: 400 }, t);
    camera.dragEnd(105);
  }

  test('Schwung klingt ab, hängt nicht an der Bildrate und endet eingerückt', () => {
    const ways = [4, 16, 50].map((frame) => {
      const { camera } = open();
      toss(camera);
      const { x, scale } = camera.view;
      let [last, step] = [x, Infinity];
      for (let now = 105 + frame; now < 905; now += frame) {
        camera.update(now);
        expect(camera.view.x - last).toBeLessThan(step);
        [step, last] = [camera.view.x - last, camera.view.x];
      }
      camera.update(905);
      const way = (camera.view.x - x) * scale;
      settle(camera, 905, frame);
      expectAtRest(camera, ...LANDSCAPE);
      return way;
    });
    expect(ways[0]).toBeGreaterThan(200);
    expect(ways[1]).toBeCloseTo(ways[0]!, 4);
    expect(ways[2]).toBeCloseTo(ways[0]!, 4);
  });

  test('Innehalten vor dem Loslassen wirft nicht', () => {
    const { camera } = open();
    camera.dragStart({ x: 700, y: 400 }, 0);
    for (let t = 10; t <= 100; t += 10) camera.dragMove({ x: 700 - t, y: 400 }, t);
    camera.dragEnd(200);
    const { view } = camera;
    camera.update(250);
    expect(camera.view).toEqual(view);
  });

  test.each([
    ['Schwung', (camera: MapCamera) => toss(camera)],
    ['Zoom', (camera: MapCamera) => camera.zoom(1, { x: 300, y: 300 }, 105)],
    ['Tastatur', (camera: MapCamera) => camera.pan(6, 0, 105)],
  ])('Anfassen hält an: %s', (_, move) => {
    const { camera } = open();
    move(camera);
    camera.update(150);
    const { view } = camera;
    camera.dragStart({ x: 500, y: 500 }, 150);
    camera.update(1000);
    expect(camera.view).toEqual(view);
    camera.dragEnd(1000);
    settle(camera, 1000);
    expect(fieldsBetween(camera, camera.view, view)).toBeLessThan(0.578);
  });

  test('Klick ohne Bewegung lässt alles stehen', () => {
    const { camera } = open();
    const { view } = camera;
    camera.dragStart({ x: 500, y: 500 }, 0);
    expect(camera.moving).toBe(true);
    camera.dragEnd(100);
    expect(camera.moving).toBe(false);
    expect(camera.view).toEqual(view);
  });
});

describe('Zoom', () => {
  test('hält den Punkt unter dem Zeiger, auch bei mehreren Rasten und während eines Zugs', () => {
    const { camera } = open();
    const at = { x: 412, y: 733 };
    const world = camera.toWorld(at);
    const expectHeld = ({ x, y }: Point) => {
      expect(camera.toScreen(world).x).toBeCloseTo(x, 4);
      expect(camera.toScreen(world).y).toBeCloseTo(y, 4);
    };
    camera.wheel(mouse(-100), at, 1000);
    for (let now = 1000; now < 1100; now += 16) {
      camera.update(now);
      expectHeld(at);
    }
    camera.wheel(mouse(-100), at, 1100);
    camera.dragStart(at, 1100);
    camera.wheel(mouse(-100), at, 1101);
    camera.dragMove({ x: 440, y: 700 }, 1120);
    for (let now = 1120; now < 2000; now += 16) {
      camera.update(now);
      expectHeld({ x: 440, y: 700 });
    }
    expect(camera.lattice.worldPerMm).toBeLessThan(latticeAt(STEP).worldPerMm);
  });

  test('eine Raste, ein Tastendruck und ein Doppelklick sind je eine Stufe', () => {
    const { camera, middle } = open();
    camera.wheel(mouse(-100), middle, 1000);
    let now = settle(camera, 1000);
    expect(camera.lattice).toEqual(latticeAt(STEP + 1));
    camera.wheel(mouse(200), middle, now);
    now = settle(camera, now);
    expect(camera.lattice).toEqual(latticeAt(STEP - 1));
    // Schnell hintereinander zählt jede Raste.
    for (let i = 0; i < 3; i++) camera.zoom(1, null, now + 20 * i);
    settle(camera, now + 40);
    expect(camera.lattice).toEqual(latticeAt(STEP + 2));
    expectAtRest(camera, ...LANDSCAPE);
  });

  test('endet an der weitesten und der nächsten Stufe', () => {
    const { camera } = open();
    camera.zoom(-99, null, 0);
    let now = settle(camera, 0);
    expect(camera.lattice).toEqual(latticeAt(stepFor(213)));
    camera.zoom(-1, null, now);
    expect(camera.moving).toBe(false);
    camera.zoom(99, null, now);
    now = settle(camera, now);
    expect(camera.lattice).toEqual(latticeAt(stepFor(0.15)));
  });

  test.each([LANDSCAPE, PORTRAIT])('um die Mitte heraus und zurück führt zum selben Ausschnitt (%i × %i)', (cols, rows) => {
    const { camera } = open(near(10, 53.5, STEP, [cols, rows]), [cols, rows]);
    camera.dragStart({ x: 0, y: 0 }, 0);
    camera.dragMove({ x: 37, y: -61 }, 10);
    camera.dragEnd(200);
    let now = settle(camera, 200);
    const { excerpt, view } = camera;
    for (const steps of [-1, -1, -20, 5, 3, 14]) {
      camera.zoom(steps, null, now);
      now = settle(camera, now);
    }
    while (camera.lattice.worldPerMm < excerpt.lattice.worldPerMm) {
      camera.zoom(-1, null, now);
      now = settle(camera, now);
    }
    expect(camera.excerpt).toEqual(excerpt);
    expect(camera.view).toEqual(view);
    // Auch, wenn es zwischendurch nicht zur Ruhe kommt.
    camera.zoom(-1, null, now);
    camera.zoom(1, null, now + 70);
    settle(camera, now + 70);
    expect(camera.excerpt).toEqual(excerpt);
  });

  test('Spreizen zoomt stufenlos um den Zeiger und rastet auf der nächstliegenden Stufe ein', () => {
    const { camera } = open();
    const at = { x: 412, y: 733 };
    const world = camera.toWorld(at);
    const { scale } = camera.view;
    camera.wheel(touchpad(0, -10, { ctrlKey: true }), at, 1000);
    expect(camera.view.scale / scale).toBeCloseTo(Math.exp(0.1), 9);
    expect(camera.toScreen(world).x).toBeCloseTo(at.x, 5);
    expect(camera.lattice).toEqual(latticeAt(STEP));
    camera.wheel(touchpad(0, -15, { ctrlKey: true }), at, 1016);
    expect(camera.lattice).toEqual(latticeAt(STEP + 1));
    settle(camera, 1016);
    expect(camera.lattice).toEqual(latticeAt(STEP + 1));
    expectAtRest(camera, ...LANDSCAPE);
  });
});

describe('Rad', () => {
  test('Wischen verschiebt, Umschalt + Rad verschiebt seitlich', () => {
    const { camera, middle } = open();
    const world = camera.toWorld(middle);
    camera.wheel(touchpad(12, 30), middle, 1000);
    expect(camera.toScreen(world).x).toBeCloseTo(middle.x - 12, 5);
    expect(camera.toScreen(world).y).toBeCloseTo(middle.y - 30, 5);
    camera.wheel(mouse(100, { shiftKey: true }), middle, 2000);
    expect(camera.lattice).toEqual(latticeAt(STEP));
    expect(camera.toWorld(middle).y).toBeCloseTo(camera.view.y, 12);
    expect(camera.view.x).toBeGreaterThan(world.x);
  });

  test('ganze Rasten ohne seitlichen Anteil sind ein Mausrad, 250 ms lang bleibt es dabei', () => {
    const none = { mouse: false, time: -Infinity };
    expect(wheelSource(mouse(-100), 0, none).mouse).toBe(true);
    expect(wheelSource({ deltaX: 0, deltaY: 3, deltaMode: 1 }, 0, none).mouse).toBe(true);
    expect(wheelSource(touchpad(0, 7), 0, none).mouse).toBe(false);
    expect(wheelSource({ ...mouse(-100), deltaX: 2 }, 0, none).mouse).toBe(false);
    expect(wheelSource({ deltaX: 0, deltaY: 100, deltaMode: 0 }, 0, none).mouse).toBe(false);
    // Trifft das Trackpad mitten im Wischen zufällig 120, verschiebt es weiter.
    const swipe = wheelSource(touchpad(0, 7), 1000, none);
    const later = wheelSource(mouse(-100), 1250, swipe);
    expect(later).toEqual({ mouse: false, time: 1250 });
    expect(wheelSource(mouse(-100), 1501, later).mouse).toBe(true);
  });
});

describe('Tastatur und Sprünge', () => {
  test.each([[1, 0], [-8, 0], [0, 2], [3, -4], [0, 1], [0, -1]])('verschiebt um %i Spalten und %i Reihen', (cols, rows) => {
    const { camera } = open();
    const { corner } = camera.excerpt;
    camera.pan(cols, rows, 0);
    // Es gleitet gleich ans Ziel und muss danach nicht noch einmal einrücken.
    expect(settle(camera, 0)).toBeLessThan(240);
    expect(camera.excerpt.corner).toEqual({ col: corner.col + cols, row: corner.row + rows });
    expectAtRest(camera, ...LANDSCAPE);
  });

  test('schnelle Tastendrücke zählen alle, Reihe für Reihe geht es gerade hinunter', () => {
    const { camera } = open();
    const { corner } = camera.excerpt;
    for (let i = 0; i < 6; i++) camera.pan(0, 1, i * 30);
    settle(camera, 180);
    expect(camera.excerpt.corner).toEqual({ col: corner.col, row: corner.row + 6 });
  });

  test('springt zu einem Ort auf die passende Stufe und zurück zum Anfang', () => {
    const { camera } = open();
    const { excerpt, view } = camera;
    camera.show({ lat: 48.14, lon: 11.58, metersPerField: 1200 }, 0);
    expectAtRest(camera, ...LANDSCAPE);
    expect(fieldsBetween(camera, camera.view, lonLatToWorld(11.58, 48.14))).toBeLessThan(0.578);
    const { metersPerField } = frameAt(camera.lattice, camera.excerpt.corner, ...LANDSCAPE);
    expect(Math.abs(Math.log2(metersPerField / 1200))).toBeLessThan(0.26);
    expect(camera.update(1)).toBe(true);
    camera.reset(2);
    expect(camera.excerpt).toEqual(excerpt);
    expect(camera.view).toEqual(view);
    expect(camera.moving).toBe(false);
  });
});

describe('Grenzen', () => {
  const drag = (camera: MapCamera, dx: number, dy: number, now: number): number => {
    camera.dragStart({ x: 0, y: 0 }, now);
    camera.dragMove({ x: dx, y: dy }, now + 10);
    camera.dragEnd(now + 200);
    return now + 200;
  };
  const box = boxOf(...LANDSCAPE);

  test.each([1, -1])('Rahmen bleibt in jeder Stufe zwischen 85° Nord und Süd (Richtung %i)', (direction) => {
    for (const step of [stepFor(213), stepFor(38), stepFor(0.15)]) {
      const { camera } = open(near(10, 0, step));
      const inside = () => {
        expect(camera.toWorld({ x: 0, y: box.y }).y).toBeGreaterThan(-1e-9);
        expect(camera.toWorld({ x: 0, y: box.y + box.height }).y).toBeLessThan(1 + 1e-9);
      };
      let now = drag(camera, 0, 1e9 * direction, 0);
      expect(Math.min(camera.view.y, 1 - camera.view.y)).toBeLessThan(0.13);
      inside();
      now = settle(camera, now, 16, inside);
      expectAtRest(camera, ...LANDSCAPE);
      camera.pan(0, -9 * direction, now);
      now = settle(camera, now, 16, inside);
      camera.zoom(-3, { x: 300, y: 300 }, now);
      settle(camera, now, 16, inside);
      const frame = frameAt(camera.excerpt.lattice, camera.excerpt.corner, ...LANDSCAPE);
      expect(excerptOfFrame(frame)).toEqual(camera.excerpt);
    }
  });

  test.each([179, -179])('Ost–West geht es ab %i° über die Datumsgrenze weiter', (lon) => {
    const { camera } = open(near(lon, 0, stepFor(38)));
    const { x, scale } = camera.view;
    settle(camera, drag(camera, -Math.sign(lon) * 900, 0, 0));
    expect((camera.view.x - x) * scale * Math.sign(lon)).toBeGreaterThan(880);
    const { lattice, corner } = camera.excerpt;
    const frame = frameAt(lattice, corner, ...LANDSCAPE);
    expect(frame.lon).toBeGreaterThanOrEqual(-180);
    expect(frame.lon).toBeLessThan(180);
    expect(Math.sign(frame.lon)).toBe(-Math.sign(lon));
    // Wieder geöffnet liegt der Plan auf denselben Feldern.
    expect(excerptOfFrame(frame)).toEqual(camera.excerpt);
  });

  test('genau auf der Datumsgrenze ist die Länge -180', () => {
    const size = boardSize(...LANDSCAPE);
    for (const x of [0, 1, 1 - 1e-16, -1e-18]) {
      const worldPerMm = 1e-5;
      const lattice = { id: 'grenze', worldPerMm, origin: { x: x - (size.width / 2) * worldPerMm, y: 0.4 } };
      const { lon } = frameAt(lattice, { col: 0, row: 0 }, ...LANDSCAPE);
      expect(lon).toBeGreaterThanOrEqual(-180);
      expect(lon).toBeLessThan(180);
    }
  });
});

describe('Umrechnung', () => {
  test.each([0, 1])('Planfelder liegen genau über den Gitterfeldern (Anfangsreihe + %i)', (odd) => {
    const corner: Field = { col: HAMBURG.corner.col, row: HAMBURG.corner.row + odd };
    const { camera } = open({ lattice: HAMBURG.lattice, corner });
    camera.dragStart({ x: 0, y: 0 }, 0);
    camera.dragMove({ x: 17, y: 5 }, 10);
    const plan = camera.planPlacement({ lattice: HAMBURG.lattice, corner });
    const grid = camera.placement(HAMBURG.lattice);
    for (const [col, row] of [[0, 0], [31, 0], [4, 7], [31, 23]] as const) {
      const under = fieldUnder(corner, col, row);
      const a = fieldCenter(col, row);
      const b = fieldCenter(under.col, under.row);
      expect(plan.x + a.x * plan.pxPerMm).toBeCloseTo(grid.x + b.x * grid.pxPerMm, 4);
      expect(plan.y + a.y * plan.pxPerMm).toBeCloseTo(grid.y + b.y * grid.pxPerMm, 4);
    }
  });

  test('Bildschirm und Welt gehen ineinander auf', () => {
    const { camera } = open();
    const p = camera.toScreen(camera.toWorld({ x: 123, y: 456 }));
    expect(p.x).toBeCloseTo(123, 5);
    expect(p.y).toBeCloseTo(456, 5);
  });

  test('sichtbare Blöcke decken den ganzen Bildschirm', () => {
    const { camera } = open();
    const { from, to } = camera.visibleBlocks(SCREEN);
    const [a, b] = [camera.toWorld({ x: 0, y: 0 }), camera.toWorld({ x: SCREEN.width, y: SCREEN.height })];
    const [first, last] = [blockRect(camera.lattice, from), blockRect(camera.lattice, to)];
    expect(first.left).toBeLessThanOrEqual(a.x);
    expect(first.top).toBeLessThanOrEqual(a.y);
    expect(last.right).toBeGreaterThanOrEqual(b.x);
    expect(last.bottom).toBeGreaterThanOrEqual(b.y);
    expect((to.x - from.x + 1) * (to.y - from.y + 1)).toBeLessThan(80);
  });

  test('neue Fenstergröße behält Mitte und Stufe, auch mitten im Zoom', () => {
    const { camera } = open();
    const { excerpt } = camera;
    const small = boxOf(32, 24, { width: 900, height: 700 });
    camera.resize(small);
    expect(camera.update(0)).toBe(true);
    expectAtRest(camera, 32, 24, small);
    expect(camera.excerpt).toEqual(excerpt);
    camera.zoom(1, { x: 200, y: 200 }, 0);
    camera.update(50);
    const { x, y } = camera.view;
    camera.resize(boxOf(32, 24));
    camera.update(50);
    expect(camera.view.x).toBeCloseTo(x, 12);
    expect(camera.view.y).toBeCloseTo(y, 12);
  });

  test('Schlüssel unterscheidet Stufe und Feld', () => {
    const { lattice, corner } = HAMBURG;
    const keys = [HAMBURG, { lattice, corner: { ...corner, col: 0 } }, { lattice: latticeAt(3), corner }].map(excerptKey);
    expect(new Set(keys).size).toBe(3);
  });
});

describe('Weniger Bewegung', () => {
  test('zoomt, verschiebt und rückt sofort ein, ohne Schwung', () => {
    const { camera } = open(HAMBURG, LANDSCAPE, true);
    camera.zoom(1, { x: 300, y: 300 }, 0);
    expectAtRest(camera, ...LANDSCAPE);
    expect(camera.lattice).toEqual(latticeAt(STEP + 1));
    const { corner } = camera.excerpt;
    camera.pan(2, 0, 10);
    expectAtRest(camera, ...LANDSCAPE);
    expect(camera.excerpt.corner).toEqual({ ...corner, col: corner.col + 2 });
    camera.dragStart({ x: 0, y: 0 }, 20);
    for (let t = 30; t < 100; t += 10) camera.dragMove({ x: t, y: 0 }, t);
    expect(camera.moving).toBe(true);
    camera.dragEnd(100);
    expectAtRest(camera, ...LANDSCAPE);
    camera.wheel(touchpad(9, 9), { x: 300, y: 300 }, 1000);
    camera.update(1050);
    expect(camera.moving).toBe(true);
    camera.update(1100);
    expectAtRest(camera, ...LANDSCAPE);
  });
});

test('Mitte eines Ausschnitts und erstes Feld gehen ineinander auf', () => {
  const { lattice, corner } = HAMBURG;
  expect(cornerFor(lattice, middleOf(lattice, corner, ...PORTRAIT), ...PORTRAIT)).toEqual(corner);
});

describe('Andere Plangröße', () => {
  const middle = (camera: MapCamera, cols: number, rows: number) => middleOf(camera.excerpt.lattice, camera.excerpt.corner, cols, rows);

  test.each([
    ['eine Stufe', HAMBURG],
    ['krummer Maßstab', excerptOfFrame(CROOKED)],
  ])('Mitte und Zoomstufe bleiben: %s', (_, start) => {
    const { camera } = open(start, LANDSCAPE, true);
    const before = camera.excerpt;
    const at = middle(camera, ...LANDSCAPE);
    camera.resizePlan(22, 33, boxOf(22, 33), 0);
    expectAtRest(camera, 22, 33);
    expect(camera.lattice.id).toBe(before.lattice.id);
    const moved = middle(camera, 22, 33);
    // Höchstens ein halbes Feld daneben, denn der Rahmen umfasst ganze Felder.
    expect(Math.hypot(moved.x - at.x, moved.y - at.y) / (camera.lattice.worldPerMm * HEX_MM)).toBeLessThan(1);
    camera.resizePlan(...LANDSCAPE, boxOf(...LANDSCAPE), 0);
    expect(excerptKey(camera.excerpt)).toBe(excerptKey(before));
    camera.reset(0);
    expect(excerptKey(camera.excerpt)).toBe(excerptKey(before));
  });
});
