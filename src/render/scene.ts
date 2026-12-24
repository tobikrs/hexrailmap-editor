import {
  boardSize,
  edgeFields,
  edgeMidpoint,
  edgeVertices,
  fieldCenter,
  fieldEdge,
  fieldKey,
  fieldLine,
  fieldVertices,
  HEX_MM,
  inBoard,
  neighbor,
  parseField,
  vertexPoint,
  type EdgeKey,
  type Field,
  type FieldKey,
  type Point,
} from '../core/hex.ts';
import {
  allFields,
  fieldName,
  inGame,
  isWater,
  diceOf,
  planSize,
  terrainAt,
  type Ferry,
  type GeoReference,
  type Place,
  type Plan,
  type Terrain,
} from '../core/plan.ts';
import {
  borderTails,
  canCarryBorder,
  rimFields,
  riverTails,
  surfaceAt,
  visibleOutline,
} from '../core/rim.ts';
import { nominalKm, worldPerMmOf } from '../geo/mercator.ts';
import { DEFAULT_DICE, numberLabel, type Dice } from '../core/dice.ts';
import { DOT_RADIUS, overlap, placeLabels, RING, type PlacedLabel } from './labels.ts';
import { chains, outline } from './outline.ts';
import {
  circle,
  line,
  middle,
  polygon,
  rect,
  textWidth,
  type Path,
  type Segment,
  type Shape,
} from './shapes.ts';
import { COLOR_STYLE, type MapStyle } from './style.ts';

export interface SceneOptions {
  style?: MapStyle;
  /** Hint at broken ferries in red (editor); on paper they are left out. */
  showBroken?: boolean;
  /** Font size of the field coordinates in mm; larger for a print shop. */
  coordinateSize?: number;
}

export const COORDINATE_MM = 1.7;
/** 6 pt, the smallest type print shops ask for. */
export const SHOP_COORDINATE_MM = 2.12;

const centerOf = (field: FieldKey): Point => {
  const { col, row } = parseField(field);
  return fieldCenter(col, row);
};

/**
 * Draws the whole plan in the style of the original: everything runs straight along the field edges. The
 * origin is the top left corner of the plan.
 */
export function buildScene(plan: Plan, options: SceneOptions = {}): Shape[] {
  const style = options.style ?? COLOR_STYLE;
  const loops = (inside: (t: Terrain) => boolean): Path =>
    outline(plan, inside).flatMap((loop) => polygon(loop.map(vertexPoint)));
  const lines = classifyEdges(plan);
  const rim = rimLines(plan);
  const tails = new Set(riverTails(plan));
  const extensions = borderTails(plan);
  const rimBorder = [...new Set([...rim.border, ...extensions])];

  const shared = new Set(lines.border.filter((edge) => plan.rivers.has(edge)));
  const rimShared = new Set(rimBorder.filter((edge) => tails.has(edge)));
  const pen = borderPen(plan, style);
  // Only where both share an edge does the side have to be determined.
  const far = shared.size + rimShared.size > 0 ? farSides(plan, extensions) : () => false;
  const names = placeLabels(plan);
  const { width, height } = planSize(plan);

  const towns = plan.places.filter(inGame);
  const rivers = new Set([...plan.rivers, ...tails]);
  const borders = new Set([...lines.border, ...rimBorder]);
  /**
   * How far rivers and borders reach from the field edge into the field, including the pale ones on the map
   * rim.
   */
  const reach = (edge: EdgeKey): number => {
    const [river, border] = [rivers.has(edge), borders.has(edge)];
    if (river) return RIVER_WIDTH / 2 + (border ? pen.width : 0);
    return border ? pen.width / 2 : 0;
  };

  const shapes: Shape[] = [
    { type: 'path', path: rect(0, 0, width, height), fill: style.land },
    ...rimAreas(plan, style),
    ...filled(loops((t) => t === 'hill'), style.hill),
    ...filled(loops((t) => t === 'lake'), style.lake),
    ...filled(loops((t) => t === 'sea'), style.sea),
    ...stroked(waves(plan), style.waves, 0.18),
    ...stroked(straight(lines.land), style.gridLand, 0.18),
    ...stroked(straight(lines.hill), style.gridHill, 0.18),
    ...stroked(straight(lines.water), style.gridWater, 0.18),
    ...stroked(hachures(plan), style.hachure, 0.28),
    ...towns.flatMap((place) => placeRing(place, centerOf(place.field), style, ringSides(place.field, reach))),
    ...stroked(straight(rim.limit), style.limit, 0.35),
    ...stroked(straight(rim.outline), style.rimOutline, 0.4),
    ...stroked(straight(rimBorder.filter((e) => !rimShared.has(e))), pen.rim, pen.width),
    ...stroked(besideRiver(rimShared, far, pen.width), pen.rim, pen.width),
    ...stroked(straight(tails), style.rimRiver, RIVER_WIDTH),
    ...stroked(straight(boundary(plan, (t) => t === 'hill')), style.outline, 0.5),
    ...stroked(straight(boundary(plan, isWater)), style.outline, 0.5),
    ...stroked(straight(lines.border.filter((e) => !shared.has(e))), pen.color, pen.width),
    ...stroked(besideRiver(shared, far, pen.width), pen.color, pen.width),
    ...stroked(straight(plan.rivers), style.river, RIVER_WIDTH),
    ...stroked(rect(-0.4, -0.4, width + 0.8, height + 0.8), style.frame, 0.8),
    ...coordinates(plan, names, style, options.coordinateSize ?? COORDINATE_MM),
    ...ferries(plan, style, options.showBroken ?? false),
  ];
  for (const harbour of plan.harbours) shapes.push(...ship(centerOf(harbour.field), style));
  for (const place of plan.places) {
    const at = centerOf(place.field);
    shapes.push(
      ...(inGame(place) ? placeNumbers(place, at, style, diceOf(plan), ringSides(place.field, reach)) : townDot(at, style)),
    );
  }
  shapes.push(...labels(names, style));
  return shapes;
}

export const RIVER_WIDTH = 1.3;
const BORDER_WIDTH = 0.95;
/** Up to this field width in km borders are fully visible, from `BORDER_FAINT` only a trace. */
const BORDER_FULL = 12;
const BORDER_FAINT = 150;

/** How strongly borders appear, 1 = full: the larger the scale, the more they distract. */
export function borderStrength(geo: GeoReference | undefined): number {
  if (!geo) return 1;
  const km = nominalKm(worldPerMmOf(geo));
  return Math.max(0, Math.min(1, 1 - Math.log(km / BORDER_FULL) / Math.log(BORDER_FAINT / BORDER_FULL)));
}

/** Share of the border colour in the mix with the paper below it; the print colours mix alike. */
export const borderShare = (geo: GeoReference | undefined): number => 0.15 + 0.85 * borderStrength(geo);

/**
 * Stroke of the border, in the playing area and on the map rim. It never disappears completely, because it
 * must not be built across.
 */
export function borderPen(plan: Pick<Plan, 'geo'>, style: MapStyle): { width: number; color: string; rim: string } {
  const strength = borderStrength(plan.geo);
  const share = borderShare(plan.geo);
  return {
    width: BORDER_WIDTH * (0.4 + 0.6 * strength),
    color: mixed(style.border, style.land, share),
    rim: mixed(style.rimBorder, style.rim.land, share),
  };
}

/** Mixes two colours `#rrggbb`. This way print and image need no transparency. */
function mixed(color: string, paper: string, share: number): string {
  const parts = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const other = parts(paper);
  return `#${parts(color)
    .map((c, i) => Math.round(c * share + other[i]! * (1 - share)).toString(16).padStart(2, '0'))
    .join('')}`;
}

/** White gap between a place ring and the river or border next to it. */
const RING_GAP = 0.3;

/**
 * Distance of the place ring from the field centre per side, clockwise from top right. Next to a river and
 * border the ring moves inwards instead of becoming thinner there.
 */
type RingSides = readonly number[];
const EVEN_RING: RingSides = Array.from({ length: 6 }, () => RING.outer);

function ringSides(field: FieldKey, reach: (edge: EdgeKey) => number): RingSides {
  const { col, row } = parseField(field);
  return EVEN_RING.map((outer, d) => {
    const inside = reach(fieldEdge(col, row, d));
    return inside > 0 ? Math.min(outer, HEX_MM / 2 - inside - RING_GAP) : outer;
  });
}

/** Hexagon around `at` whose sides each lie `inset` within `sides`. */
function ringPath(at: Point, sides: RingSides, inset: number): Path {
  const normal = (d: number) => {
    const angle = ((d - 1) * Math.PI) / 3;
    return { x: Math.cos(angle), y: Math.sin(angle) };
  };
  return polygon(
    sides.map((side, d) => {
      // Intersection of this side with the next.
      const next = (d + 1) % 6;
      const [a, b] = [side - inset, sides[next]! - inset];
      const [n, m] = [normal(d), normal(next)];
      const [s, t] = [(a - b / 2) / 0.75, (b - a / 2) / 0.75];
      return { x: at.x + n.x * s + m.x * t, y: at.y + n.y * s + m.y * t };
    }),
  );
}

const filled = (path: Path, fill: string): Shape[] =>
  path.length ? [{ type: 'path', path, fill }] : [];
const stroked = (path: Path, stroke: string, width: number): Shape[] =>
  path.length ? [{ type: 'path', path, stroke, width }] : [];

/** Edges as connected straight polylines. */
const straight = (edges: Iterable<EdgeKey>): Path =>
  chains(edges).flatMap((chain) => line(...chain.map(vertexPoint)));

/** Whether this side of an edge is the cut-off one. */
type FarSide = (side: Field, other: Field) => boolean;

/**
 * Which side of a border is seen as beyond it: the area with fewer places, otherwise the smaller one. An open
 * line separates nothing, then the first side applies.
 */
function farSides(plan: Plan, extensions: readonly EdgeKey[]): FarSide {
  const closed = new Set([...plan.borders, ...extensions]);
  const towns = new Set(plan.places.filter(inGame).map((p) => p.field));
  const rank = new Map<FieldKey, number>();
  const dry = ({ col, row }: Field) => {
    const terrain = surfaceAt(plan, col, row);
    return terrain !== undefined && !isWater(terrain);
  };
  for (const start of [...allFields(plan), ...rimFields(plan.cols, plan.rows)]) {
    if (rank.has(fieldKey(start.col, start.row)) || !dry(start)) continue;
    const area = [start];
    const seen = new Set([fieldKey(start.col, start.row)]);
    for (const { col, row } of area) {
      for (let d = 0; d < 6; d++) {
        const n = neighbor(col, row, d);
        const key = fieldKey(n.col, n.row);
        const edge = fieldEdge(col, row, d);
        // Only through visible land, otherwise the way would lead around the border behind the frame.
        if (seen.has(key) || closed.has(edge) || !canCarryBorder(plan, edge)) continue;
        seen.add(key);
        area.push(n);
      }
    }
    // A place weighs more than any number of fields.
    const weight = [...seen].reduce((sum, key) => sum + (towns.has(key) ? plan.cols * plan.rows * 2 : 1), 0);
    for (const key of seen) rank.set(key, weight);
  }
  return (side, other) => rank.get(fieldKey(side.col, side.row))! <= rank.get(fieldKey(other.col, other.row))!;
}

/**
 * Borders on river edges: the river has precedence and stays where it is, the border lines it on the far
 * side.
 */
function besideRiver(edges: Iterable<EdgeKey>, far: FarSide, width: number): Path {
  const shift = (RIVER_WIDTH + width) / 2;
  return [...edges].flatMap((edge) => {
    const [first, second] = edgeFields(edge);
    const target = far(first, second) ? first : second;
    const c = fieldCenter(target.col, target.row);
    const [a, b] = edgeVertices(edge).map(vertexPoint) as [Point, Point];
    const dx = ((c.x - (a.x + b.x) / 2) / (HEX_MM / 2)) * shift;
    const dy = ((c.y - (a.y + b.y) / 2) / (HEX_MM / 2)) * shift;
    return line({ x: a.x + dx, y: a.y + dy }, { x: b.x + dx, y: b.y + dy });
  });
}

/** Edges around a terrain in the plan. If it continues on the map rim or ends at the frame, there is none. */
function boundary(plan: Plan, inside: (t: Terrain) => boolean): EdgeKey[] {
  return allFields(plan).flatMap(({ col, row }) => {
    if (!inside(terrainAt(plan, col, row)!)) return [];
    return [0, 1, 2, 3, 4, 5].flatMap((d) => {
      const n = neighbor(col, row, d);
      const other = surfaceAt(plan, n.col, n.row);
      return !other || inside(other) ? [] : [fieldEdge(col, row, d)];
    });
  });
}

/** Areas of the map rim, pale and without grid: there is no play here. */
function rimAreas(plan: Plan, style: MapStyle): Shape[] {
  const paths = new Map<Terrain, Segment[]>();
  for (const field of rimFields(plan.cols, plan.rows)) {
    const terrain = surfaceAt(plan, field.col, field.row)!;
    const path = paths.get(terrain) ?? [];
    path.push(...polygon(visibleOutline(plan.cols, plan.rows, field)));
    paths.set(terrain, path);
  }
  return [...paths].map(([terrain, path]) => ({ type: 'path', path, fill: style.rim[terrain] }));
}

/** Outlines and borders in which a rim field is involved, and the line towards the playing area (`limit`). */
function rimLines(plan: Plan): { outline: EdgeKey[]; border: EdgeKey[]; limit: EdgeKey[] } {
  const { width, height } = boardSize(plan.cols, plan.rows);
  const lines = { outline: new Set<EdgeKey>(), border: new Set<EdgeKey>(), limit: new Set<EdgeKey>() };
  for (const { col, row } of rimFields(plan.cols, plan.rows)) {
    const own = surfaceAt(plan, col, row)!;
    for (let d = 0; d < 6; d++) {
      const n = neighbor(col, row, d);
      const other = surfaceAt(plan, n.col, n.row);
      if (other === undefined) continue;
      const edge = fieldEdge(col, row, d);
      const { x, y } = edgeMidpoint(edge);
      if (inBoard(plan.cols, plan.rows, n.col, n.row)) lines.limit.add(edge);
      // Between two rim fields the edge mostly lies beyond the frame.
      else if (x <= 0 || y <= 0 || x >= width || y >= height) continue;
      if (isWater(own) !== isWater(other) || (own === 'hill') !== (other === 'hill')) lines.outline.add(edge);
      if (plan.borders.has(edge)) lines.border.add(edge);
    }
  }
  return { outline: [...lines.outline], border: [...lines.border], limit: [...lines.limit] };
}

/** Field coordinates on free land fields where there is no name and no mark. */
function coordinates(plan: Plan, names: readonly PlacedLabel[], style: MapStyle, size: number): Shape[] {
  const taken = new Set([...plan.places, ...plan.harbours].map((p) => p.field));
  return allFields(plan).flatMap(({ col, row }): Shape[] => {
    const terrain = terrainAt(plan, col, row);
    const field = fieldKey(col, row);
    if (terrain !== 'land' || taken.has(field)) return [];
    const { x, y } = fieldCenter(col, row);
    // Room that no name may enter; larger type gets the room its own text needs.
    const half = size === COORDINATE_MM ? 2.2 : textWidth(fieldName(field), size, 'medium') / 2 + 0.2;
    const tall = size / COORDINATE_MM;
    const box = { x1: x - half, y1: y - tall, x2: x + half, y2: y + tall };
    if (names.some((name) => overlap(name.box, box) > 0)) return [];
    return [
      {
        type: 'text',
        x,
        y: y + middle(size),
        text: fieldName(field),
        size,
        font: 'medium',
        fill: style.coordinates,
        anchor: 'middle',
      },
    ];
  });
}

/** Sorts the inner edges by the terrain on both sides. Outlines come separately. */
function classifyEdges(plan: Plan) {
  const lines = { land: [], hill: [], water: [], border: [] } as Record<
    'land' | 'hill' | 'water' | 'border',
    EdgeKey[]
  >;
  for (const { col, row } of allFields(plan)) {
    for (const direction of [1, 2, 3]) {
      const edge = fieldEdge(col, row, direction);
      const [a, b] = edgeFields(edge).map((f) => terrainAt(plan, f.col, f.row));
      if (a === undefined || b === undefined) continue;
      if (isWater(a) !== isWater(b)) continue;
      if (isWater(a)) lines.water.push(edge);
      else if (plan.borders.has(edge)) lines.border.push(edge);
      else if (a === 'hill' && b === 'hill') lines.hill.push(edge);
      else if (a !== 'hill' && b !== 'hill') lines.land.push(edge);
    }
  }
  return lines;
}

/** Hachures on the edge `a`–`b` of a hill field: short strokes inwards, as on the original. */
export function hachureSegments(center: Point, a: Point, b: Point): Segment[] {
  const segments: Segment[] = [];
  const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  // Unit vector from the edge to the field centre; the distance from edge to centre is 6 mm.
  const [nx, ny] = [(center.x - m.x) / 6, (center.y - m.y) / 6];
  for (let i = 0; i < 6; i++) {
    const t = (i + 0.5) / 6;
    const p = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
    segments.push(['M', p.x, p.y], ['L', p.x + nx * 1.25, p.y + ny * 1.25]);
  }
  return segments;
}

function hachures(plan: Plan): Path {
  const path: Segment[] = [];
  for (const { col, row } of allFields(plan)) {
    if (terrainAt(plan, col, row) !== 'hill') continue;
    const c = fieldCenter(col, row);
    const v = fieldVertices(col, row).map(vertexPoint);
    for (let d = 0; d < 6; d++) {
      const n = neighbor(col, row, d);
      const other = surfaceAt(plan, n.col, n.row);
      if (other === undefined || other === 'hill') continue;
      path.push(...hachureSegments(c, v[d]!, v[(d + 1) % 6]!));
    }
  }
  return path;
}

/** Four shallow wavy lines of a water field. */
export function waveSegments({ x, y }: Point): Segment[] {
  return [-4.8, -1.6, 1.6, 4.8].flatMap((dy): Segment[] => {
    const count = Math.abs(dy) > 3 ? 2 : 4;
    const step = 2.7;
    const left = x - (count * step) / 2;
    const segments: Segment[] = [['M', left, y + dy]];
    for (let i = 0; i < count; i++) {
      const from = left + i * step;
      segments.push([
        'C', from + step / 3, y + dy - 1.1, from + (2 * step) / 3, y + dy + 1.1, from + step, y + dy,
      ]);
    }
    return segments;
  });
}

function waves(plan: Plan): Path {
  return allFields(plan)
    .filter(({ col, row }) => isWater(terrainAt(plan, col, row)))
    .flatMap(({ col, row }) => waveSegments(fieldCenter(col, row)));
}

const BROKEN = '#d8232a';

/**
 * Line of a ferry from landing to landing: straight pieces that lead only across water. Without a connection,
 * the direct route.
 */
export function ferryPoints(plan: Plan, { from, to, path }: Ferry): Point[] {
  const points = [from, ...path, to].map(centerOf);
  if (path.length === 0) return points;
  const clear = (i: number, j: number) =>
    fieldLine(points[i]!, points[j]!).every(({ col, row }) => {
      const key = fieldKey(col, row);
      return key === from || key === to || isWater(terrainAt(plan, col, row));
    });
  const result = [points[0]!];
  for (let i = 0; i < points.length - 1; ) {
    let next = points.length - 1;
    while (next > i + 1 && !clear(i, next)) next--;
    result.push(points[next]!);
    i = next;
  }
  return result;
}

/** At a place the line starts at its ring, otherwise it would run through the number. */
function ferryEnd(plan: Plan, field: FieldKey, from: Point, towards: Point): Point {
  if (!plan.places.some((p) => p.field === field && inGame(p))) return from;
  const [dx, dy] = [towards.x - from.x, towards.y - from.y];
  const length = Math.hypot(dx, dy);
  const across = Math.max(
    ...[0, 60, 120].map((deg) => Math.abs(dx * Math.cos((deg * Math.PI) / 180) + dy * Math.sin((deg * Math.PI) / 180))),
  );
  const t = Math.min(1, RING.outer / across);
  return length ? { x: from.x + dx * t, y: from.y + dy * t } : from;
}

function ferries(plan: Plan, style: MapStyle, showBroken: boolean): Shape[] {
  return plan.ferries.flatMap((ferry): Shape[] => {
    const points = ferryPoints(plan, ferry);
    const last = points.length - 1;
    const path = line(
      ferryEnd(plan, ferry.from, points[0]!, points[1]!),
      ...points.slice(1, last),
      ferryEnd(plan, ferry.to, points[last]!, points[last - 1]!),
    );
    if (ferry.path.length === 0) {
      return showBroken ? [{ type: 'path', path, stroke: BROKEN, width: 0.6, dash: [1, 1.6] }] : [];
    }
    return [
      // Dark fringe, so that the white line is visible over white land too.
      { type: 'path', path, stroke: style.ferry, width: 1.7 },
      { type: 'path', path, stroke: '#ffffff', width: 1.05 },
    ];
  });
}

/** Harbour mark: small steamship. */
export function ship({ x, y }: Point, style: MapStyle): Shape[] {
  const at = (points: [number, number][]) => points.map(([dx, dy]) => ({ x: x + dx, y: y + dy }));
  const hull = polygon(at([[-3.1, 0.5], [3.3, 0.5], [2.3, 2.2], [-2.4, 2.2]]));
  const cabin = polygon(at([[-1.9, 0.5], [-1.9, -0.7], [1.6, -0.7], [1.6, 0.5]]));
  const funnel = polygon(at([[-0.6, -0.7], [-0.6, -2.3], [0.5, -2.3], [0.5, -0.7]]));
  const outlineOf = [...hull, ...cabin, ...funnel];
  return [
    { type: 'path', path: outlineOf, fill: '#ffffff', stroke: '#ffffff', width: 1.6 },
    { type: 'path', path: outlineOf, fill: style.ink },
    { type: 'path', path: line(...at([[-1.3, -0.1], [1, -0.1]])), stroke: '#ffffff', width: 0.35, dash: [0.01, 0.75] },
  ];
}

/** Hexagon like a field, only smaller. */
export const hexagon = ({ x, y }: Point, r: number): Path =>
  polygon(
    [-2, -1, 1, 2, 1, -1].map((dy, i) => ({
      x: x + ([0, 1, 1, 0, -1, -1][i]! * r * Math.sqrt(3)) / 2,
      y: y + (dy * r) / 2,
    })),
  );

/**
 * Numbers as lines: one or two side by side, three on two lines (“11/”, “12/13”). Three digit numbers are too
 * wide for that: they go one above the other, three in a row as “222–” over “224”.
 */
function numberLines(place: Pick<Place, 'kind' | 'numbers'>, dice: Dice): string[] {
  const texts = place.numbers.map((n) => numberLabel(dice, place.kind, n));
  if (texts.length < 2) return [texts.join()];
  if (dice.length === 3 && place.kind === 'town') {
    const inARow = texts.length === 3 && place.numbers[2]! - place.numbers[0]! === 2;
    return inARow ? [`${texts[0]}–`, texts[2]!] : texts;
  }
  if (texts.length === 2) return [texts.join('/')];
  return [`${texts[0]}/`, texts.slice(1).join('/')];
}

/** Largest size at which stacked three digit numbers stay inside the ring, by number of lines. */
const STACKED_MM: Readonly<Record<number, number>> = { 2: 3.4, 3: 2.5 };
/** The dash makes the upper line of „222–224“ wider, so its corners need a little more room. */
const DASHED_MM = 3.1;

/** Thick red ring inside the whole field; special destinations are filled completely. */
function placeRing({ kind }: Pick<Place, 'kind'>, at: Point, style: MapStyle, sides = EVEN_RING): Shape[] {
  const special = kind === 'special';
  const solid = special && style.specialFilled;
  return [
    {
      type: 'path',
      path: ringPath(at, sides, RING.width / 2),
      fill: solid ? style.town : '#ffffff',
      stroke: style.town,
      width: RING.width,
    },
    ...(special && !solid ? stroked(ringPath(at, sides, RING.width + 0.5), style.town, 0.3) : []),
  ];
}

/** Numbers in the centre of the ring, even if it lies further inwards on one side. */
function placeNumbers(
  place: Pick<Place, 'kind' | 'numbers'>,
  field: Point,
  style: MapStyle,
  dice: Dice,
  sides = EVEN_RING,
): Shape[] {
  const [upRight, right, downRight, downLeft, left, upLeft] = sides as [number, number, number, number, number, number];
  const at = {
    x: field.x + (right - left) / 2,
    y: field.y + (downRight + downLeft - upRight - upLeft) / (2 * Math.sqrt(3)),
  };
  const special = place.kind === 'special';
  const fill = special && style.specialFilled ? '#ffffff' : style.ink;
  if (place.numbers.length === 0) return [{ type: 'path', path: circle(at.x, at.y, 0.9), fill }];
  const lines = numberLines(place, dice);
  // Several numbers fill the width inside the ring up to a narrow gap.
  const room = left + right - 2 * RING.width - 0.8;
  const fitting = Math.min(...lines.map((text) => room / textWidth(text, 1, 'bold')));
  const stacked = dice.length !== 3 ? undefined : lines[0]!.endsWith('–') ? DASHED_MM : STACKED_MM[lines.length];
  const size = place.numbers.length > 1 ? Math.min(fitting, stacked ?? fitting) : Math.min(special ? 4.8 : 5.2, fitting);
  const pitch = size * 1.05;
  return lines.map((text, i) => {
    const y = at.y + middle(size) + (i - (lines.length - 1) / 2) * pitch;
    return { type: 'text', x: at.x, y, text, size, font: 'bold', fill, anchor: 'middle' };
  });
}

/** Place mark in full field size, for the legend. */
export const placeSymbol = (
  place: Pick<Place, 'kind' | 'numbers'>,
  at: Point,
  style: MapStyle,
  dice: Dice = DEFAULT_DICE,
): Shape[] => [...placeRing(place, at, style), ...placeNumbers(place, at, style, dice)];

/** Town that does not take part: red dot in the field centre. */
export const townDot = ({ x, y }: Point, style: MapStyle): Shape[] => [
  { type: 'path', path: circle(x, y, DOT_RADIUS + 0.4), fill: style.halo },
  { type: 'path', path: circle(x, y, DOT_RADIUS), fill: style.town },
];

const labels = (names: readonly PlacedLabel[], style: MapStyle): Shape[] =>
  names.flatMap((label) => {
    const lines = label.lines.map((text, i) => ({
      type: 'text' as const,
      x: label.x,
      y: label.y + i * label.size * 1.02,
      text,
      size: label.size,
      font: label.font,
      fill: style.ink,
      anchor: 'middle' as const,
    }));
    return [
      ...lines.map((line) => ({ ...line, halo: { color: style.halo, width: 0.55 } })),
      // The fringe around the umlaut dots of a line would otherwise cover the foot of the line above.
      ...lines.slice(0, -1),
    ];
  });

