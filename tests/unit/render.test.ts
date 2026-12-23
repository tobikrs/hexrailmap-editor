import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { addFerry, addPlace, paintTerrain, setBorders, setRivers } from '../../src/core/commands.ts';
import { parsePlan } from '../../src/core/file.ts';
import {
  distanceToSegment,
  edgeVertices,
  fieldCenter,
  fieldEdge,
  HEX_RADIUS,
  parseField,
  vertexNeighbors,
  vertexPoint,
  type Point,
} from '../../src/core/hex.ts';
import { createPlan } from '../../src/core/plan.ts';
import { mapName, placeLabels, RING, symbolSize } from '../../src/render/labels.ts';
import { chains, outline } from '../../src/render/outline.ts';
import { borderPen, buildScene, placeSymbol } from '../../src/render/scene.ts';
import { textWidth } from '../../src/render/shapes.ts';
import { COLOR_STYLE } from '../../src/render/style.ts';
import { shapesToSvg } from '../../src/render/svg.ts';

const plan = parsePlan(
  readFileSync(new URL('../fixtures/beispiel.dampfross.json', import.meta.url), 'utf8'),
);

test('Umriss folgt genau den Feldkanten', () => {
  const lake = paintTerrain([{ col: 2, row: 2 }, { col: 3, row: 2 }], 'lake').apply(createPlan(7, 6));
  const loops = outline(lake, (t) => t === 'lake');
  expect(loops).toHaveLength(1);
  loops[0]!.forEach((v, i, loop) => expect(vertexNeighbors(v)).toContain(loop[(i + 1) % loop.length]));
  expect(loops[0]).toHaveLength(10);
});

test('Karte verläuft geradlinig: nur Wellen und Kreise haben Bögen', () => {
  const dry = createPlan(8, 8);
  const edges = [0, 1, 2].map((d) => fieldEdge(3, 3, d));
  const scene = buildScene(setRivers(edges, true).apply(paintTerrain([{ col: 5, row: 5 }], 'hill').apply(dry)));
  const curved = scene.filter((s) => s.type === 'path' && s.path.some((p) => p[0] === 'C'));
  expect(curved).toEqual([]);
  const river = scene.find((s) => s.type === 'path' && s.stroke === COLOR_STYLE.river);
  const corners = [...new Set(edges.flatMap(edgeVertices))].map(vertexPoint).map((p) => `${p.x} ${p.y}`);
  expect(river?.type === 'path' && river.path.map((p) => `${p[1]} ${p[2]}`).sort()).toEqual(corners.sort());
});

test('Zusammenfluss zerfällt in drei Linienzüge ab derselben Ecke', () => {
  const [a] = edgeVertices(fieldEdge(3, 3, 0));
  const edges = [0, 1, 2, 3, 4, 5].flatMap((d) => [fieldEdge(3, 3, d), fieldEdge(3, 2, d), fieldEdge(2, 3, d), fieldEdge(2, 2, d)])
    .filter((e) => edgeVertices(e).includes(a));
  expect(chains(new Set(edges))).toHaveLength(3);
});

test('Namen verdecken im Beispielplan weder Nummern noch einander', () => {
  const boxes = placeLabels(plan).map((l) => {
    const w = Math.max(...l.lines.map((t) => textWidth(t, l.size, l.font)));
    return { x1: l.x - w / 2, x2: l.x + w / 2, y1: l.y - 2.1, y2: l.y + (l.lines.length - 1) * 3.06 + 0.5, text: l.lines.join(' ') };
  });
  expect(boxes).toHaveLength(39);
  const discs = plan.places.map((p) => {
    const { col, row } = parseField(p.field);
    const c = fieldCenter(col, row);
    const { half, radius } = symbolSize(p);
    const [w, h] = [half - 0.1, radius - 0.1];
    return { x1: c.x - w, x2: c.x + w, y1: c.y - h, y2: c.y + h, text: `Zeichen ${p.name}` };
  });
  const hits = boxes.flatMap((a, i) =>
    [...boxes.slice(i + 1), ...discs]
      .filter((b) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2)
      .map((b) => `${a.text} / ${b.text}`),
  );
  expect(hits).toEqual([]);
});

test('Mehrere Nummern stehen mit Schrägstrich lesbar im Ring und bleiben im Feld', () => {
  for (const [numbers, lines] of [
    [[25], ['25']],
    [[25, 26], ['25/26']],
    [[44, 45, 46], ['44/', '45/46']],
  ] as const) {
    const place = { kind: 'town' as const, numbers };
    const shapes = placeSymbol(place, { x: 0, y: 0 }, COLOR_STYLE);
    const texts = shapes.filter((s) => s.type === 'text');
    expect(texts.map((t) => t.text)).toEqual(lines);
    const inner = RING.outer - RING.width;
    for (const t of texts) {
      // Auf dem verkleinerten A4-Ausdruck (Feld 11,3 mm) noch mindestens 6 Punkt groß.
      expect((t.size * (11.3 / 12) * 72) / 25.4).toBeGreaterThan(6);
      // Alle vier Ecken der Zeile liegen innerhalb des Rings.
      const x = textWidth(t.text, t.size, 'bold') / 2;
      for (const y of [t.y, t.y - 0.69 * t.size]) {
        expect(x).toBeLessThan(inner);
        expect(Math.abs(y) + x / Math.sqrt(3)).toBeLessThan((inner * 2) / Math.sqrt(3));
      }
    }
    // Der Rand füllt das Feld, lässt aber die Kante für Flüsse und Grenzen frei.
    expect(symbolSize(place).radius).toBeGreaterThan(HEX_RADIUS * 0.9);
    expect(symbolSize(place).radius).toBeLessThan(HEX_RADIUS - 0.4);
  }
});

test('Der rote Rand läuft innen am ganzen Feld um, Fähren enden an ihm', () => {
  const field = { col: 1, row: 2 };
  const c = fieldCenter(field.col, field.row);
  let strait = paintTerrain([0, 1, 2, 3, 4, 5].flatMap((row) => [2, 3].map((col) => ({ col, row }))), 'sea').apply(createPlan(7, 6));
  strait = addPlace('1,2', 'town', 'Emden').apply(strait);
  strait = addFerry('1,2', '4,2').apply(strait);
  const paths = buildScene(strait).filter((s) => s.type === 'path');
  const ring = paths.find((s) => s.stroke === COLOR_STYLE.town && s.width === RING.width)!;
  const xs = ring.path.flatMap((p) => (p[0] === 'M' || p[0] === 'L' ? [p[1]] : []));
  expect(Math.max(...xs) + RING.width / 2).toBeCloseTo(c.x + RING.outer);
  expect(RING.outer).toBeGreaterThan(5.4);
  const ferry = paths.find((s) => s.stroke === COLOR_STYLE.ferry)!;
  const [, x, y] = ferry.path[0] as [string, number, number];
  expect(Math.hypot(x - c.x, y - c.y)).toBeGreaterThanOrEqual(RING.outer - 1e-6);
});

test('Neben Fluss und Grenze rückt der Ortsrand nach innen und bleibt gleich stark', () => {
  const c = fieldCenter(3, 3);
  const edges = [2, 3].map((d) => fieldEdge(3, 3, d));
  const town = addPlace('3,3', 'town', 'Hamburg').apply(createPlan(9, 7));
  const plan = setRivers(edges, true).apply(town);
  const paths = buildScene(plan).filter((s) => s.type === 'path');
  const rings = paths.filter((s) => s.stroke === COLOR_STYLE.town && s.width === RING.width);
  expect(rings).toHaveLength(1);
  const corners = rings[0]!.path.flatMap((p) => (p[0] === 'M' || p[0] === 'L' ? [{ x: p[1], y: p[2] }] : []));
  const river = paths.find((s) => s.stroke === COLOR_STYLE.river)!;
  for (const edge of edges) {
    const [a, b] = edgeVertices(edge).map(vertexPoint) as [Point, Point];
    const nearest = Math.min(...corners.map((p) => distanceToSegment(p, a, b)));
    // Zwischen Rand und Fluss bleibt Weiß, ohne dass etwas den Rand überdeckt.
    expect(nearest - RING.width / 2 - river.width! / 2).toBeGreaterThan(0.25);
  }
  expect(paths.some((s) => s.stroke === COLOR_STYLE.halo)).toBe(false);
  // Die Nummer bleibt in der Mitte des Rands, also etwas höher als sonst.
  const numberY = (p: typeof plan) =>
    buildScene(p).flatMap((s) => (s.type === 'text' && s.text === '11' ? [s.y] : []))[0]!;
  expect(numberY(plan)).toBeLessThan(numberY(town));
  expect(numberY(town) - numberY(plan)).toBeLessThan(0.5);
  expect(corners.every((p) => Math.abs(p.x - c.x) < RING.outer)).toBe(true);
});

test('Der Ortsrand weicht auch einer Grenze aus, im Feld und am blassen Kartenrand', () => {
  const inner = (p: ReturnType<typeof createPlan>) => {
    const ring = buildScene(p).find((s) => s.type === 'path' && s.stroke === COLOR_STYLE.town && s.width === RING.width);
    if (ring?.type !== 'path') throw new Error('Kein Ortsrand');
    return ring.path.flatMap((s) => (s[0] === 'M' || s[0] === 'L' ? [{ x: s[1], y: s[2] }] : []));
  };
  // 0,1 liegt am linken Kartenrand, Richtung 4 zeigt hinaus, Richtung 1 ins Spielfeld.
  const town = addPlace('0,1', 'town', 'Aachen').apply(createPlan(9, 7));
  for (const direction of [1, 4]) {
    const edge = fieldEdge(0, 1, direction);
    const [a, b] = edgeVertices(edge).map(vertexPoint) as [Point, Point];
    const gap = (p: typeof town) => Math.min(...inner(p).map((c) => distanceToSegment(c, a, b))) - RING.width / 2;
    expect(gap(setBorders([edge], true).apply(town))).toBeGreaterThan(gap(town) + 0.2);
  }
});

test('Stadtpunkt: roter Punkt in der Feldmitte, der Name kleiner daneben, kein Rand', () => {
  const dotted = addPlace('3,3', 'dot', 'Prag').apply(createPlan(9, 7));
  const c = fieldCenter(3, 3);
  const [label] = placeLabels(dotted);
  expect(label!.lines).toEqual(['PRAG']);
  expect(label!.box.x1).toBeGreaterThan(c.x + 1.25);
  expect(label!.size).toBeLessThan(placeLabels(addPlace('3,3', 'town', 'Prag').apply(createPlan(9, 7)))[0]!.size);
  const scene = buildScene(dotted).filter((s) => s.type === 'path');
  expect(scene.some((s) => s.fill === COLOR_STYLE.town)).toBe(true);
  expect(scene.some((s) => s.stroke === COLOR_STYLE.town && s.width === RING.width)).toBe(false);
});

test('Namen stehen in Großbuchstaben, ß wird zu ẞ', () => {
  expect(mapName(' Großenhude an der Hölle')).toBe('GROẞENHUDE AN DER HÖLLE');
});

test('Zweizeilige Namen: Kein weißer Saum liegt über der oberen Zeile', () => {
  const place = { ...plan.places[0]!, field: '1,1', name: 'Straßenbahn-Museum Äußere Höhe' };
  const texts = buildScene({ ...createPlan(3, 3), places: [place] }).filter((s) => s.type === 'text');
  expect(texts.filter((t) => t.halo).map((t) => t.text)).toEqual(['STRAẞENBAHN-MUSEUM', 'ÄUẞERE HÖHE']);
  const lastHalo = texts.findLastIndex((t) => t.halo);
  expect(texts.slice(lastHalo + 1).map((t) => t.text)).toEqual(['STRAẞENBAHN-MUSEUM']);
});

test('Fluss und Grenze auf derselben Kante: der Fluss behält seinen Platz, die Grenze säumt ihn', () => {
  // Die Grenze schließt das Feld ein; auf dieser Seite liegt der Saum.
  const enclosed = setBorders([0, 1, 2, 3, 4, 5].map((d) => fieldEdge(3, 3, d)), true).apply(createPlan(7, 7));
  const edge = fieldEdge(3, 3, 1);
  const scene = buildScene(setRivers([edge], true).apply(enclosed));
  const positions = (color: string) =>
    scene.flatMap((s) => (s.type === 'path' && s.stroke === color ? s.path.map((p) => Number(p[1])) : []));
  const x = fieldCenter(3, 3).x + 6;
  expect(positions(COLOR_STYLE.river)).toEqual([expect.closeTo(x), expect.closeTo(x)]);
  expect(positions(COLOR_STYLE.border)).toContainEqual(expect.closeTo(x - (1.3 + 0.95) / 2));
});

test('Grenzen werden mit wachsendem Maßstab dünner und blasser, verschwinden aber nie', () => {
  const bordered = setBorders([fieldEdge(3, 3, 1)], true).apply(createPlan(7, 7));
  const pen = (metersPerField?: number) =>
    borderPen(metersPerField ? { ...bordered, geo: { lat: 50, lon: 10, metersPerField } } : bordered, COLOR_STYLE);
  const full = { width: 0.95, color: COLOR_STYLE.border, rim: COLOR_STYLE.rimBorder };
  expect(pen()).toEqual(full);
  expect(pen(12_000)).toEqual(full);
  const [land, europe, widest] = [pen(38_000), pen(100_000), pen(200_000)];
  expect(land.width).toBeLessThan(full.width);
  expect(europe.width).toBeLessThan(land.width);
  expect(widest).toEqual({ width: expect.closeTo(0.38), color: '#f9dedf', rim: expect.any(String) });
  const drawn = buildScene({ ...bordered, geo: { lat: 50, lon: 10, metersPerField: 38_000 } });
  expect(drawn).toContainEqual(expect.objectContaining({ stroke: land.color, width: land.width }));
});

test('SVG enthält Orte, maskiert Sonderzeichen und keine ungültigen Zahlen', () => {
  const svg = shapesToSvg(buildScene({ ...plan, places: [{ ...plan.places[0]!, name: 'A & <B>' }] }));
  expect(svg).toContain('A &amp; &lt;B&gt;');
  expect(svg).not.toMatch(/NaN|undefined|Infinity/);
});

test('jedes einheitliche Gelände und winzige Pläne lassen sich zeichnen', () => {
  for (const terrain of ['land', 'hill', 'sea', 'lake'] as const) {
    expect(shapesToSvg(buildScene(createPlan(3, 3, { terrain })))).not.toMatch(/NaN|undefined/);
  }
});
