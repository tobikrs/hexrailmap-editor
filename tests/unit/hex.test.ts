import { expect, test } from 'vitest';
import {
  boardSize,
  DEFAULT_COLS,
  DEFAULT_ROWS,
  distance,
  edgeAt,
  edgeBetween,
  edgeFields,
  edgeNet,
  edgeVertices,
  fieldAt,
  fieldCenter,
  fieldDistance,
  fieldEdge,
  fieldLine,
  fieldVertices,
  HEX_MM,
  neighbor,
  neighbors,
  netPath,
  vertexAt,
  vertexFields,
  vertexNeighbors,
  vertexPoint,
} from '../../src/core/hex.ts';

const fields = Array.from({ length: 7 * 6 }, (_, i) => ({ col: i % 7, row: Math.floor(i / 7) }));

test('Standardplan misst rund 390 × 253 mm', () => {
  const { width, height } = boardSize(DEFAULT_COLS, DEFAULT_ROWS);
  expect(width).toBe(390);
  expect(height).toBeCloseTo(252.88, 2);
});

test('gegenüberliegende Kanten liegen 12 mm auseinander, Kanten sind gleich lang', () => {
  const v = fieldVertices(3, 2).map(vertexPoint);
  expect(v[1]!.x - v[4]!.x).toBeCloseTo(HEX_MM);
  v.forEach((p, i) => expect(distance(p, v[(i + 1) % 6]!)).toBeCloseTo(HEX_MM / Math.sqrt(3)));
});

test('jede Kante hat von beiden Feldern aus denselben Schlüssel', () => {
  for (const { col, row } of fields) {
    for (let d = 0; d < 6; d++) {
      const n = neighbor(col, row, d);
      const edge = fieldEdge(col, row, d);
      expect(fieldEdge(n.col, n.row, (d + 3) % 6)).toBe(edge);
      expect(edgeFields(edge)).toEqual(expect.arrayContaining([{ col, row }, n]));
    }
  }
});

test('Kanten- und Eckenschlüssel sind eindeutig', () => {
  const edges = new Set(fields.flatMap(({ col, row }) => [0, 1, 2, 3, 4, 5].map((d) => fieldEdge(col, row, d))));
  // Innere Kanten doppelt gezählt: 42 Felder * 6 = 2 * innen + Rand.
  const inner = [...edges].filter((e) => edgeFields(e).every((f) => f.col >= 0 && f.row >= 0 && f.col < 7 && f.row < 6));
  expect(2 * inner.length + (edges.size - inner.length)).toBe(42 * 6);
  const midpoints = new Set([...edges].map((e) => {
    const [a, b] = edgeVertices(e).map(vertexPoint);
    return `${(a!.x + b!.x).toFixed(4)} ${(a!.y + b!.y).toFixed(4)}`;
  }));
  expect(midpoints.size).toBe(edges.size);
  const [a, b] = edgeVertices(fieldEdge(2, 2, 1));
  expect(edgeBetween(a, b)).toBe(edgeBetween(b, a));
});

test('Ecken: drei Felder und drei Nachbarecken, wechselseitig', () => {
  for (const { col, row } of fields) {
    for (const v of fieldVertices(col, row)) {
      expect(vertexFields(v)).toHaveLength(3);
      expect(vertexFields(v)).toContainEqual({ col, row });
      const around = vertexNeighbors(v);
      expect(new Set(around).size).toBe(3);
      for (const other of around) {
        expect(vertexNeighbors(other)).toContain(v);
        expect(distance(vertexPoint(v), vertexPoint(other))).toBeCloseTo(HEX_MM / Math.sqrt(3));
      }
    }
  }
});

test('Kantennetz enthält nur innere Kanten und findet kürzeste Wege', () => {
  const net = edgeNet(5, 5);
  for (const [v, list] of net) {
    for (const other of list) {
      expect(net.get(other)).toContain(v);
      for (const f of edgeFields(edgeBetween(v, other))) {
        expect(f.col >= 0 && f.row >= 0 && f.col < 5 && f.row < 5).toBe(true);
      }
    }
  }
  const [from, , , to] = fieldVertices(2, 2);
  expect(netPath(net, from!, to!)).toHaveLength(4);
  expect(netPath(net, from!, 'gibt es nicht')).toBeNull();
});

test('Punkt zu Feld, Ecke und Kante', () => {
  for (const { col, row } of fields) {
    const c = fieldCenter(col, row);
    expect(fieldAt({ x: c.x + 3, y: c.y - 4 })).toEqual({ col, row });
    expect(fieldAt({ x: c.x - 5.9, y: c.y + 0.5 })).toEqual({ col, row });
    expect(vertexAt({ x: c.x, y: c.y + 6 }).key).toBe(fieldVertices(col, row)[3]);
    expect(edgeAt({ x: c.x + 5, y: c.y }).key).toBe(fieldEdge(col, row, 1));
  }
});

test('Abstand und lückenlose Linie', () => {
  expect(neighbors(4, 3).map((n) => fieldDistance({ col: 4, row: 3 }, n))).toEqual([1, 1, 1, 1, 1, 1]);
  expect(fieldDistance({ col: 0, row: 0 }, { col: 4, row: 0 })).toBe(4);
  const cells = fieldLine(fieldCenter(1, 1), fieldCenter(9, 6));
  cells.slice(1).forEach((f, i) => expect(fieldDistance(cells[i]!, f)).toBe(1));
});
