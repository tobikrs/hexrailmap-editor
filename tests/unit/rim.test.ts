/** Kartenrand: angeschnittene Felder, die nur zeigen, wie die Landschaft weitergeht. */
import { describe, expect, test } from 'vitest';
import { checkPlan } from '../../src/core/check.ts';
import { addPlace, brushFields, fillTerrain, paintTerrain, setBorders, setRivers } from '../../src/core/commands.ts';
import { parsePlan, PlanFileError, serializePlan } from '../../src/core/file.ts';
import { boardSize, edgeVertices, fieldEdge, neighbor, vertexPoint } from '../../src/core/hex.ts';
import { History } from '../../src/core/history.ts';
import { allFields, createPlan, terrainAt, type Plan, type Terrain } from '../../src/core/plan.ts';
import { borderTails, rimFields, riverTails, surfaceAt, visibleOutline } from '../../src/core/rim.ts';
import { buildScene } from '../../src/render/scene.ts';
import { COLOR_STYLE, INK_SAVING_STYLE } from '../../src/render/style.ts';

const COLS = 6;
const ROWS = 5;
const left = { col: -1, row: 1 };
const paint = (plan: Plan, terrain: Terrain, ...fields: [number, number][]) =>
  paintTerrain(fields.map(([col, row]) => ({ col, row })), terrain).apply(plan);

/** Fläche eines Vielecks. */
const area = (points: { x: number; y: number }[]) =>
  Math.abs(
    points.reduce((sum, p, i) => {
      const q = points[(i + 1) % points.length]!;
      return sum + p.x * q.y - q.x * p.y;
    }, 0) / 2,
  );

test.each([
  [COLS, ROWS],
  [7, 4],
  [1, 1],
  [32, 24],
])('Spielfelder und Randfelder füllen den Rahmen ohne Lücke (%i × %i)', (cols, rows) => {
  const { width, height } = boardSize(cols, rows);
  const fields = [...allFields(createPlan(cols, rows)), ...rimFields(cols, rows)];
  const outlines = fields.map((f) => visibleOutline(cols, rows, f));
  expect(outlines.reduce((sum, o) => sum + area(o), 0)).toBeCloseTo(width * height, 4);
  for (const { x, y } of outlines.flat()) {
    expect(Math.min(x, y, width - x, height - y)).toBeGreaterThan(-1e-6);
  }
});

describe('Gelände am Rand', () => {
  test('folgt den Nachbarfeldern im Plan', () => {
    const sea = createPlan(COLS, ROWS, { terrain: 'sea' });
    for (const f of rimFields(COLS, ROWS)) expect(surfaceAt(sea, f.col, f.row)).toBe('sea');
    // Der Nachbar in derselben Zeile zählt mehr, wenn alle verschieden sind.
    const mixed = paint(createPlan(COLS, ROWS), 'hill', [0, 1]);
    expect(surfaceAt(paint(mixed, 'lake', [0, 0]), -1, 1)).toBe('hill');
    expect(terrainAt(sea, -1, 1)).toBeUndefined();
    expect(surfaceAt(sea, -2, 1)).toBeUndefined();
  });

  test('lässt sich malen, zurücksetzen und rückgängig machen', () => {
    const history = new History(createPlan(COLS, ROWS));
    history.run(paintTerrain([left], 'sea'));
    expect(surfaceAt(history.plan, -1, 1)).toBe('sea');
    history.run(paintTerrain([left], 'land'));
    expect(history.plan.rim.size).toBe(0);
    history.undo();
    expect(surfaceAt(history.plan, -1, 1)).toBe('sea');
    history.undo();
    expect(surfaceAt(history.plan, -1, 1)).toBe('land');
  });

  test('speichert nur, was vom Automatischen abweicht', () => {
    expect(paint(createPlan(COLS, ROWS), 'land', [-1, 1]).rim.size).toBe(0);
    // Breiter Pinsel: Plan und Rand werden zusammen Meer, der Rand folgt von allein.
    const plan = createPlan(COLS, ROWS);
    const coast = paintTerrain(brushFields(plan, { col: 0, row: 1 }, 3), 'sea').apply(plan);
    expect(surfaceAt(coast, -1, 1)).toBe('sea');
    expect(coast.rim.size).toBe(0);
  });

  test('Füllen nimmt den Rand mit, springt an ihm aber nicht weiter', () => {
    const divided = paint(createPlan(COLS, ROWS), 'sea', ...[0, 1, 2, 3, 4].map((row): [number, number] => [3, row]));
    const filled = fillTerrain({ col: 0, row: 0 }, 'hill').apply(divided);
    expect(surfaceAt(filled, -1, 1)).toBe('hill');
    expect(terrainAt(filled, 5, 0)).toBe('land');
    expect(surfaceAt(filled, COLS, 2)).toBe('land');
  });

  test('gehört nicht zum Spiel: keine Orte, keine Flüsse, kein Befund', () => {
    const plan = paint(createPlan(COLS, ROWS), 'hill', [-1, 1]);
    expect(addPlace('-1,1', 'town').apply(plan)).toBe(plan);
    const towardsRim = [0, 1, 2, 3, 4, 5].find((d) => neighbor(0, 1, d).col === -1)!;
    expect(setRivers([fieldEdge(0, 1, towardsRim)], true).apply(plan).rivers.size).toBe(0);
    expect(checkPlan(plan)).toEqual(checkPlan(createPlan(COLS, ROWS)));
  });
});

describe('Plandatei', () => {
  test('Rand bleibt erhalten, Dateien ohne Rand laden weiter', () => {
    const plan = paint(createPlan(COLS, ROWS), 'sea', [-1, 1], [2, -1], [COLS, 2]);
    expect(plan.rim.size).toBe(3);
    expect(parsePlan(serializePlan(plan))).toEqual(plan);
    expect(serializePlan(createPlan(COLS, ROWS))).not.toContain('"rim"');
  });

  test.each([['0,0', 'M'], ['-1,0', 'M'], ['-1,1', 'X'], ['99,1', 'M'], [3, 'M'], ['-1,1']])(
    'verständliche Meldung bei Fehlern: %j',
    (...entry) => {
      const text = JSON.stringify({ ...JSON.parse(serializePlan(createPlan(COLS, ROWS))), rim: [entry] });
      expect(() => parsePlan(text)).toThrow(PlanFileError);
      expect(() => parsePlan(text)).toThrow(/Kartenrand/);
    },
  );
});

describe('Kartenbild', () => {
  const stroked = (plan: Plan, color: string) =>
    buildScene(plan).flatMap((s) => (s.type === 'path' && s.stroke === color ? s.path : []));

  test('zwischen Meer und Randmeer liegt keine Küste, zwischen Land und Randmeer schon', () => {
    const sea = createPlan(COLS, ROWS, { terrain: 'sea' });
    expect(stroked(sea, COLOR_STYLE.outline)).toEqual([]);
    expect(stroked(sea, COLOR_STYLE.rimOutline)).toEqual([]);
    expect(stroked(sea, COLOR_STYLE.limit).length).toBeGreaterThan(0);
    const coast = paint(createPlan(COLS, ROWS), 'sea', [-1, 1]);
    expect(stroked(coast, COLOR_STYLE.rimOutline).length).toBeGreaterThan(0);
  });

  test('Randfarben sind blasser als im Spiel; tintensparend sind dort die Felder weiß, der Rand getönt', () => {
    const light = (color: string) => [1, 3, 5].reduce((sum, i) => sum + parseInt(color.slice(i, i + 2), 16), 0);
    for (const terrain of ['hill', 'sea', 'lake'] as const) {
      expect(light(COLOR_STYLE.rim[terrain])).toBeGreaterThan(light(COLOR_STYLE[terrain]));
    }
    for (const terrain of ['land', 'hill', 'sea', 'lake'] as const) {
      expect(INK_SAVING_STYLE.rim[terrain]).not.toBe(INK_SAVING_STYLE[terrain]);
      expect(COLOR_STYLE.rim[terrain]).not.toBe(COLOR_STYLE[terrain]);
    }
  });

  test('Flüsse laufen über die Plankante genau bis zum Rahmen', () => {
    const { width, height } = boardSize(COLS, ROWS);
    let tails = 0;
    for (const { col, row } of allFields(createPlan(COLS, ROWS))) {
      for (let d = 0; d < 6; d++) {
        const plan = setRivers([fieldEdge(col, row, d)], true).apply(createPlan(COLS, ROWS));
        for (const edge of riverTails(plan)) {
          tails++;
          const river = [...plan.rivers].flatMap(edgeVertices);
          const [end, ...more] = edgeVertices(edge).filter((v) => !river.includes(v));
          expect(more).toEqual([]);
          const { x, y } = vertexPoint(end!);
          expect(Math.min(x, y, width - x, height - y)).toBeCloseTo(0);
        }
      }
    }
    expect(tails).toBeGreaterThan(0);
  });

  test('am Randwasser endet der Fluss, denn dort mündet er', () => {
    const edge = fieldEdge(0, 0, 0);
    const river = [0, 1, 2, 3, 4, 5]
      .map((d) => fieldEdge(1, 0, d))
      .map((e) => setRivers([e], true).apply(createPlan(COLS, ROWS)))
      .find((p) => riverTails(p).length > 0)!;
    expect(river.rivers.has(edge)).toBe(false);
    const flooded = paint(river, 'sea', ...rimFields(COLS, ROWS).map((f): [number, number] => [f.col, f.row]));
    expect(flooded.rivers.size).toBe(1);
    expect(riverTails(flooded)).toEqual([]);
  });

  test('Grenzen gehen am Rand blass bis zum Rahmen weiter', () => {
    const { width, height } = boardSize(COLS, ROWS);
    let tails = 0;
    for (const { col, row } of allFields(createPlan(COLS, ROWS))) {
      for (let d = 0; d < 6; d++) {
        const plan = setBorders([fieldEdge(col, row, d)], true).apply(createPlan(COLS, ROWS));
        for (const edge of borderTails(plan)) {
          tails++;
          const line = [...plan.borders].flatMap(edgeVertices);
          const [end] = edgeVertices(edge).filter((v) => !line.includes(v));
          const { x, y } = vertexPoint(end!);
          expect(Math.min(x, y, width - x, height - y)).toBeCloseTo(0);
          expect(stroked(plan, COLOR_STYLE.rimBorder).length).toBeGreaterThan(0);
        }
      }
    }
    expect(tails).toBeGreaterThan(0);
  });

  test('eine schon gezeichnete Fortsetzung am Rand bekommt keine zweite', () => {
    const empty = createPlan(COLS, ROWS);
    const [line, tail] = allFields(empty)
      .flatMap(({ col, row }) => [0, 1, 2, 3, 4, 5].map((d) => fieldEdge(col, row, d)))
      .map((edge) => [edge, borderTails(setBorders([edge], true).apply(empty))] as const)
      .find(([, tails]) => tails.length === 1)!;
    const drawn = setBorders([line, tail[0]!], true).apply(empty);
    expect(drawn.borders.size).toBe(2);
    expect(borderTails(drawn)).toEqual([]);
    expect(stroked(drawn, COLOR_STYLE.rimBorder).length).toBeGreaterThan(0);
    expect(parsePlan(serializePlan(drawn))).toEqual(drawn);
  });
});
