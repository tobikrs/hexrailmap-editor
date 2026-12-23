import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { paintTerrain, setRivers } from '../../src/core/commands.ts';
import { parsePlan } from '../../src/core/file.ts';
import {
  edgeVertices,
  fieldCenter,
  fieldEdge,
  parseField,
  vertexNeighbors,
  vertexPoint,
} from '../../src/core/hex.ts';
import { createPlan } from '../../src/core/plan.ts';
import { mapName, placeLabels, SYMBOL_HALF_WIDTH, SYMBOL_RADIUS } from '../../src/render/labels.ts';
import { chains, outline } from '../../src/render/outline.ts';
import { buildScene } from '../../src/render/scene.ts';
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
  expect(boxes).toHaveLength(42);
  const discs = plan.places.map((p) => {
    const { col, row } = parseField(p.field);
    const c = fieldCenter(col, row);
    const [w, h] = [SYMBOL_HALF_WIDTH - 0.1, SYMBOL_RADIUS - 0.1];
    return { x1: c.x - w, x2: c.x + w, y1: c.y - h, y2: c.y + h, text: `Zeichen ${p.name}` };
  });
  const hits = boxes.flatMap((a, i) =>
    [...boxes.slice(i + 1), ...discs]
      .filter((b) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2)
      .map((b) => `${a.text} / ${b.text}`),
  );
  expect(hits).toEqual([]);
});

test('Namen stehen in Großbuchstaben, ß wird zu ẞ', () => {
  expect(mapName(' Großenhude an der Hölle')).toBe('GROẞENHUDE AN DER HÖLLE');
});

test('Fluss und Grenze auf derselben Kante laufen nebeneinander', () => {
  const abroad = paintTerrain([{ col: 3, row: 3 }], 'abroad').apply(createPlan(7, 7));
  const edge = fieldEdge(3, 3, 1);
  const scene = buildScene(setRivers([edge], true).apply(abroad));
  const positions = (color: string) =>
    scene.flatMap((s) => (s.type === 'path' && s.stroke === color ? s.path.map((p) => Number(p[1])) : []));
  const x = fieldCenter(3, 3).x + 6;
  expect(positions(COLOR_STYLE.river).every((v) => v > x)).toBe(true);
  expect(positions(COLOR_STYLE.border)).toContainEqual(expect.closeTo(x - 0.62));
});

test('SVG enthält Orte, maskiert Sonderzeichen und keine ungültigen Zahlen', () => {
  const svg = shapesToSvg(buildScene({ ...plan, places: [{ ...plan.places[0]!, name: 'A & <B>' }] }));
  expect(svg).toContain('A &amp; &lt;B&gt;');
  expect(svg).not.toMatch(/NaN|undefined|Infinity/);
});

test('jedes einheitliche Gelände und winzige Pläne lassen sich zeichnen', () => {
  for (const terrain of ['land', 'hill', 'sea', 'lake', 'abroad'] as const) {
    expect(shapesToSvg(buildScene(createPlan(3, 3, { terrain })))).not.toMatch(/NaN|undefined/);
  }
});
