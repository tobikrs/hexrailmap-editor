import { edgeVertices, fieldCenter, parseField, vertexPoint, type Point } from '../core/hex.ts';
import { allFields, planSize, terrainAt, type Place, type Plan } from '../core/plan.ts';
import { textWidth, type FontName } from './shapes.ts';

export const LABEL_SIZE = 2.8;
/** Städte außerhalb des Spiels treten zurück. */
const DOT_LABEL_SIZE = 2.3;
const LINE_HEIGHT = 1.02;
/**
 * Ortszeichen: ein dicker Rand, der innen am ganzen Feld umläuft. Maße von der Feldmitte zur Kante,
 * das Feld selbst misst 6 mm. Außen bleibt Platz für Umrisse, Flüsse und Grenzen auf der Kante.
 */
export const RING = { outer: 5.55, width: 1.4 } as const;
export const DOT_RADIUS = 1.25;

/** Halbe Breite und halbe Höhe des Zeichens. */
export const symbolSize = ({ kind }: Pick<Place, 'kind'>): { half: number; radius: number } =>
  kind === 'dot'
    ? { half: DOT_RADIUS, radius: DOT_RADIUS }
    : { half: RING.outer, radius: (RING.outer * 2) / Math.sqrt(3) };

export interface PlacedLabel {
  lines: string[];
  /** Waagerechte Mitte und Grundlinie der ersten Zeile. */
  x: number;
  y: number;
  font: FontName;
  size: number;
  /** Belegte Fläche. */
  box: Box;
}

export interface Box {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface Request {
  text: string;
  at: Point;
  /** Halbe Breite und halbe Höhe des Zeichens, zu dem der Name gehört. */
  half: number;
  radius: number;
  font: FontName;
  size: number;
}

interface Obstacle {
  box: Box;
  weight: number;
  /** Gilt nicht für den Namen, der zu diesem Punkt gehört. */
  except?: Point;
}

interface Option {
  label: PlacedLabel;
  box: Box;
  cost: number;
}

export const overlap = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1)) *
  Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));

const boxAround = (p: Point, w: number, h = w): Box => ({
  x1: p.x - w,
  y1: p.y - h,
  x2: p.x + w,
  y2: p.y + h,
});

/** Eine Zeile, bei langen Namen zusätzlich ein Umbruch nahe der Mitte. */
function wrappings(text: string): string[][] {
  if (text.length < 11) return [[text]];
  const breaks = [...text.matchAll(/ |-(?=\S)|\/(?=\S)/g)].map((m) => m.index);
  const best = breaks.sort((a, b) => Math.abs(a - text.length / 2) - Math.abs(b - text.length / 2))[0];
  if (best === undefined) return [[text]];
  const cut = text[best] === ' ' ? best : best + 1;
  return [[text], [text.slice(0, cut), text.slice(best + 1)]];
}

function options(request: Request, all: readonly Obstacle[], board: Box) {
  const obstacles = all.filter((o) => o.except !== request.at);
  const { at, half, radius, font, size } = request;
  const result: Option[] = [];
  wrappings(request.text).forEach((lines, wrap) => {
    const width = Math.max(...lines.map((l) => textWidth(l, size, font)));
    const height = lines.length * size * LINE_HEIGHT;
    const side = half + 0.9 + width / 2;
    const above = radius + 0.35 + height / 2;
    // Bevorzugt rechts, dann oben und unten; Schrägen als Ausweg.
    const spots: [number, number, number][] = [
      [side, 0, 0],
      [0, -above, 0.7],
      [0, above, 0.8],
      [-side, 0, 1],
    ];
    for (const sx of [1, -1]) {
      for (const sy of [-1, 1]) {
        spots.push([sx * (half * 0.6 + width / 2), sy * (above - 0.7), 1.6]);
        spots.push([sx * (width / 4), sy * above, 1.8]);
        spots.push([sx * side, sy * 2, 1.8]);
      }
    }
    for (const [dx, dy, rank] of spots) {
      const c = { x: at.x + dx, y: at.y + dy };
      const box = boxAround(c, width / 2 + 0.3, height / 2);
      let cost = rank + wrap * 0.9;
      cost += 60 * (areaOf(box) - overlap(box, board));
      for (const o of obstacles) cost += o.weight * overlap(box, o.box);
      result.push({
        box,
        cost,
        label: {
          box,
          lines,
          font,
          size,
          x: c.x,
          y: c.y - height / 2 + size * 0.82,
        },
      });
    }
  });
  return result;
}

const areaOf = (b: Box) => (b.x2 - b.x1) * (b.y2 - b.y1);

const centerOf = (field: string): Point => {
  const { col, row } = parseField(field);
  return fieldCenter(col, row);
};

/** Großbuchstaben wie auf dem Original; ß wird zum großen ẞ statt zu SS. */
export const mapName = (name: string): string => name.trim().replaceAll('ß', 'ẞ').toUpperCase();

/**
 * Legt Namen so, dass sie keine Nummern und einander möglichst nicht verdecken. Jeder Name wählt
 * unter festen Lagen reihum die günstigste, bis sich nichts mehr bewegt.
 */
export function placeLabels(plan: Plan): PlacedLabel[] {
  const { width, height } = planSize(plan);
  const board: Box = { x1: 0.8, y1: 0.8, x2: width - 0.8, y2: height - 0.8 };
  const obstacles: Obstacle[] = [];
  const requests: Request[] = [];

  for (const place of plan.places) {
    const at = centerOf(place.field);
    const { half, radius } = symbolSize(place);
    obstacles.push({ box: boxAround(at, half + 0.15, radius + 0.15), weight: 40 });
    // Neben einem Punkt halten andere Namen Abstand, sonst wirken sie wie seiner.
    if (place.kind === 'dot') obstacles.push({ box: boxAround(at, half + 1.6, radius), weight: 40, except: at });
    const text = mapName(place.name);
    const font = place.kind === 'special' ? 'bold' : 'medium';
    const size = place.kind === 'dot' ? DOT_LABEL_SIZE : LABEL_SIZE;
    if (text) requests.push({ text, at, half, radius, font, size });
  }
  for (const harbour of plan.harbours) {
    const at = centerOf(harbour.field);
    obstacles.push({ box: boxAround(at, 2.6), weight: 25 });
    if (harbour.name) {
      const text = mapName(harbour.name);
      requests.push({ text, at, half: 2.6, radius: 4.4, font: 'italic', size: LABEL_SIZE });
    }
  }
  for (const edge of plan.rivers) {
    const [a, b] = edgeVertices(edge).map(vertexPoint) as [Point, Point];
    for (const t of [0.2, 0.5, 0.8]) {
      const p = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
      obstacles.push({ box: boxAround(p, 0.9), weight: 0.35 });
    }
  }
  for (const ferry of plan.ferries) {
    for (const f of ferry.path) obstacles.push({ box: boxAround(centerOf(f), 1.6), weight: 0.4 });
  }
  for (const { col, row } of allFields(plan)) {
    if (terrainAt(plan, col, row) !== 'hill') continue;
    obstacles.push({ box: boxAround(fieldCenter(col, row), 4, 3), weight: 0.05 });
  }

  const all = requests.map((r) => options(r, obstacles, board));
  const chosen = all.map((list) => cheapest(list, () => 0));
  for (let round = 0, moved = true; moved && round < 12; round++) {
    moved = false;
    all.forEach((list, i) => {
      const best = cheapest(list, (option) =>
        chosen.reduce((sum, o, j) => (j === i ? sum : sum + 30 * overlap(option.box, o.box)), 0),
      );
      if (best !== chosen[i]) {
        chosen[i] = best;
        moved = true;
      }
    });
  }
  return chosen.map((o) => o.label);
}

function cheapest(list: readonly Option[], extra: (option: Option) => number): Option {
  let best = list[0]!;
  let bestCost = Infinity;
  for (const option of list) {
    const cost = option.cost + extra(option);
    if (cost < bestCost - 1e-9) {
      bestCost = cost;
      best = option;
    }
  }
  return best;
}
