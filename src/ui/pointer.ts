import {
  addFerry,
  addPlace,
  brushFields,
  fillTerrain,
  movePlace,
  paintTerrain,
  removeFerries,
  removePlaces,
  setBorders,
  setRivers,
} from '../core/commands.ts';
import { writeNumber } from '../core/dice.ts';
import { isShore } from '../core/ferries.ts';
import {
  distance,
  DIRECTIONS,
  distanceToSegment,
  edgeAt,
  edgeBetween,
  edgeVertices,
  fieldAt,
  fieldCenter,
  fieldEdge,
  fieldKey,
  fieldLine,
  HEX_RADIUS,
  netPath,
  parseField,
  vertexAt,
  type EdgeKey,
  type EdgeNet,
  type Field,
  type Point,
  type VertexKey,
} from '../core/hex.ts';
import {
  allFields,
  canBuildOn,
  canCarryRiver,
  diceOf,
  numbersFor,
  placeAt,
  terrainAt,
  terrainOf,
  type Ferry,
  type Place,
  type PlaceKind,
  type Plan,
} from '../core/plan.ts';
import { canCarryBorder, rimFields, surfaceAt } from '../core/rim.ts';
import { ferryPoints } from '../render/scene.ts';
import type { Editor } from './editor.svelte.ts';

/** Ein laufender Zug mit gedrückter Taste. */
interface Drag {
  move(point: Point): void;
  end(): void;
}

export const RIM_HINT =
  'Der blasse Kartenrand gehört nicht zum Spiel. Hier lassen sich nur Gelände und Grenzen ändern.';

/** Fluss und Grenze sind Linien auf den Feldkanten und werden gleich gezeichnet. */
export const LINES = {
  river: {
    layer: 'rivers',
    name: 'Fluss',
    set: setRivers,
    canCarry: canCarryRiver,
    blocked: 'Flüsse liegen nur zwischen zwei Landfeldern.',
  },
  border: {
    layer: 'borders',
    name: 'Grenze',
    set: setBorders,
    canCarry: canCarryBorder,
    blocked: 'Grenzen liegen nur an Land, nicht am Wasser.',
  },
} as const;
type LineKind = keyof typeof LINES;

/** Bis zum roten Rand des Orts; dahinter liegen Flüsse und Grenzen auf der Feldkante. */
const PLACE_REACH = 5;
export const LINE_REACH = 2.4;
/** So nah muss der Zeiger einer Ecke kommen, damit der Fluss dorthin läuft. */
const VERTEX_REACH = HEX_RADIUS * 0.45;

/** Warum diese Art hier nicht liegen darf. */
export const whereAllowed = (kind: PlaceKind): string =>
  kind === 'dot' ? 'Stadtpunkte brauchen Land.' : 'Orte brauchen Flachland oder Hügel.';

const centerOf = (field: string): Point => {
  const { col, row } = parseField(field);
  return fieldCenter(col, row);
};

export const placeNear = (plan: Plan, point: Point): Place | undefined =>
  plan.places.find((p) => distance(centerOf(p.field), point) <= PLACE_REACH);

export function ferryNear(plan: Plan, point: Point): Ferry | undefined {
  return plan.ferries.find((ferry) => {
    const points = ferryPoints(plan, ferry);
    return points.some((p, i) => i > 0 && distanceToSegment(point, points[i - 1]!, p) <= LINE_REACH);
  });
}

/**
 * Beginnt die Aktion des aktiven Werkzeugs an einem Punkt (Millimeter im Plan).
 * `null`: Es gibt nichts zu tun, die Karte darf verschoben werden.
 */
export function startDrag(editor: Editor, point: Point, remove: boolean): Drag | null {
  const { col, row } = fieldAt(point);
  const inside = terrainAt(editor.plan, col, row) !== undefined;
  const surface = surfaceAt(editor.plan, col, row);
  switch (editor.tool) {
    case 'hand':
      return null;
    case 'select':
      return select(editor, point);
    case 'brush':
      return brush(editor, point);
    case 'fill':
      if (surface) editor.run(fillTerrain({ col, row }, editor.terrain));
      return still;
    case 'river':
    case 'border':
      return drawLine(editor, point, remove, editor.tool);
    case 'town':
    case 'special':
    case 'dot':
      if (inside) return setPlace(editor, point, editor.tool);
      if (surface) editor.notify(RIM_HINT);
      return still;
    case 'ferry':
      if (inside) ferry(editor, fieldKey(col, row));
      else if (surface) editor.notify(RIM_HINT);
      return still;
    case 'eraser':
      return erase(editor, point);
  }
}

const still: Drag = { move() {}, end() {} };

function select(editor: Editor, point: Point): Drag | null {
  const place = placeNear(editor.plan, point);
  if (place) return dragPlace(editor, place);
  const line = ferryNear(editor.plan, point);
  editor.selection = line ? { type: 'ferry', id: line.id } : null;
  return line ? still : null;
}

function dragPlace(editor: Editor, place: Place): Drag {
  editor.selection = { type: 'place', id: place.id };
  editor.beginStroke('Ort verschieben');
  let target = place.field;
  return {
    move(point) {
      const { col, row } = fieldAt(point);
      const field = fieldKey(col, row);
      if (field === target) return;
      target = field;
      editor.redrawStroke(movePlace(place.id, field));
    },
    end() {
      editor.endStroke();
      if (target !== place.field && !canBuildOn(terrainOf(editor.plan, target))) {
        editor.notify(whereAllowed(place.kind));
      }
    },
  };
}

function brush(editor: Editor, start: Point): Drag {
  editor.beginStroke('Gelände malen');
  let last = start;
  const paint = (point: Point) => {
    const fields = fieldLine(last, point).flatMap((f) =>
      brushFields(editor.plan, f, editor.brushSize),
    );
    editor.run(paintTerrain(fields, editor.terrain));
    last = point;
  };
  paint(start);
  return { move: paint, end: () => editor.endStroke() };
}

/** Alle Kanten, die diese Linie tragen können, als Netz aus Ecken. */
function lineNet(plan: Plan, canCarry: (plan: Plan, edge: EdgeKey) => boolean): EdgeNet {
  const net: EdgeNet = new Map();
  const link = (a: VertexKey, b: VertexKey) => net.set(a, [...(net.get(a) ?? []), b]);
  const fields = [...allFields(plan), ...rimFields(plan.cols, plan.rows)];
  const edges = new Set(fields.flatMap(({ col, row }) => DIRECTIONS.map((d) => fieldEdge(col, row, d))));
  for (const edge of edges) {
    if (!canCarry(plan, edge)) continue;
    const [a, b] = edgeVertices(edge);
    link(a, b);
    link(b, a);
  }
  return net;
}

function drawLine(editor: Editor, start: Point, remove: boolean, kind: LineKind): Drag {
  const { layer, name, set, canCarry, blocked } = LINES[kind];
  const base = editor.plan;
  const net = lineNet(base, canCarry);
  const trail: VertexKey[] = [];
  let last = start;
  editor.beginStroke(`${name} ${remove ? 'löschen' : 'zeichnen'}`);

  const visit = (point: Point) => {
    const near = vertexAt(point);
    const from = trail.at(-1);
    if (near.distance > VERTEX_REACH || near.key === from || !net.has(near.key)) return;
    if (from === undefined) {
      trail.push(near.key);
      return;
    }
    // Zurückziehen nimmt das letzte Stück wieder weg.
    if (near.key === trail.at(-2)) {
      trail.pop();
      return;
    }
    const path = netPath(net, from, near.key);
    if (path && path.length <= 9) trail.push(...path.slice(1));
  };
  const edges = (): EdgeKey[] => trail.slice(1).map((v, i) => edgeBetween(trail[i]!, v));
  visit(start);
  return {
    move(point) {
      const steps = Math.ceil(distance(last, point) / 1.5);
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        visit({ x: last.x + (point.x - last.x) * t, y: last.y + (point.y - last.y) * t });
      }
      last = point;
      editor.redrawStroke(set(edges(), !remove));
    },
    end() {
      editor.endStroke();
      if (distance(start, last) > 2.5) return;
      // Kein Zug, sondern ein Klick: einzelne Kante umschalten.
      const { key, distance: away } = edgeAt(start);
      if (away > LINE_REACH) return;
      if (!canCarry(base, key)) {
        editor.notify(blocked);
        return;
      }
      editor.run(set([key], !remove && !base[layer].has(key)));
    },
  };
}

function allTaken(plan: Plan): string {
  const [dice, numbers] = [diceOf(plan), numbersFor(plan, 'town')];
  const [first, last] = [writeNumber(dice, numbers[0]!), writeNumber(dice, numbers.at(-1)!)];
  return `Alle Nummern von ${first} bis ${last} sind vergeben. Der Ort bleibt ohne Nummer.`;
}

function setPlace(editor: Editor, point: Point, kind: PlaceKind): Drag {
  const existing = placeNear(editor.plan, point);
  if (existing) return dragPlace(editor, existing);
  const { col, row } = fieldAt(point);
  const field = fieldKey(col, row);
  if (!canBuildOn(terrainOf(editor.plan, field))) {
    editor.notify(whereAllowed(kind));
    return still;
  }
  if (!editor.run(addPlace(field, kind))) return still;
  const place = placeAt(editor.plan, field)!;
  editor.selection = { type: 'place', id: place.id };
  if (place.numbers.length === 0 && kind !== 'dot') {
    editor.notify(
      kind === 'town'
        ? allTaken(editor.plan)
        : 'S1 bis S6 sind vergeben. Das Sonderziel bleibt ohne Nummer.',
    );
  }
  // Erst nach dem Loslassen, sonst nimmt der Klick dem Namensfeld den Fokus.
  return { move() {}, end: () => editor.nameRequest++ };
}

function ferry(editor: Editor, field: string): void {
  if (!isShore(editor.plan, field)) {
    editor.notify('Fähren beginnen und enden auf einem Landfeld am Wasser.');
    return;
  }
  const from = editor.ferryStart;
  if (from === null || from === field) {
    editor.ferryStart = from === field ? null : field;
    return;
  }
  editor.ferryStart = null;
  const known = editor.plan.ferries.some((f) => [f.from, f.to].sort().join() === [from, field].sort().join());
  if (known) {
    editor.notify('Diese Fähre gibt es schon.');
  } else if (editor.run(addFerry(from, field))) {
    const added = editor.plan.ferries.at(-1)!;
    editor.selection = { type: 'ferry', id: added.id };
  } else {
    editor.notify('Zwischen diesen Feldern gibt es keine Verbindung über Wasser.', 'error');
  }
}

type EraseTarget =
  | { type: 'place'; place: Place }
  | { type: 'river'; edge: EdgeKey }
  | { type: 'border'; edge: EdgeKey }
  | { type: 'ferry'; ferry: Ferry }
  | { type: 'field'; field: Field };

/** Was ein Zug mit dem Radierer entfernt: nur Eingezeichnetes (Orte, Linien, Fähren) oder auch Gelände. */
export type Erasing = 'drawn' | 'all';

/**
 * Was der Radierer an diesem Punkt entfernt: Orte vor Flüssen vor Grenzen vor Fähren vor Gelände,
 * das wieder Flachland wird. `erasing` gilt für den laufenden Zug.
 */
export function eraseTarget(plan: Plan, point: Point, erasing: Erasing | null = null): EraseTarget | null {
  const place = placeNear(plan, point);
  if (place) return { type: 'place', place };
  const edge = edgeAt(point);
  if (edge.distance <= LINE_REACH) {
    for (const type of ['river', 'border'] as const) {
      if (plan[LINES[type].layer].has(edge.key)) return { type, edge: edge.key };
    }
  }
  const line = ferryNear(plan, point);
  if (line) return { type: 'ferry', ferry: line };
  if (erasing === 'drawn') return null;
  const field = fieldAt(point);
  const terrain = surfaceAt(plan, field.col, field.row);
  return terrain && terrain !== 'land' ? { type: 'field', field } : null;
}

/**
 * Trifft ein Zug zuerst etwas Eingezeichnetes, verschont er das Gelände. Sonst verschwänden beim
 * Radieren eines Flusses auch die Hügel daneben.
 */
function erase(editor: Editor, start: Point): Drag {
  editor.beginStroke('Radieren');
  let last = start;
  /** Fluss und Grenze auf derselben Kante: Ein Zug nimmt nur eines von beiden. */
  const erased = new Set<EdgeKey>();
  const at = (point: Point) => {
    const target = eraseTarget(editor.plan, point, editor.erasing);
    if (!target) return;
    editor.erasing ??= target.type === 'field' ? 'all' : 'drawn';
    if (target.type === 'place') editor.run(removePlaces([target.place.id]));
    else if (target.type === 'river' || target.type === 'border') {
      if (erased.has(target.edge)) return;
      erased.add(target.edge);
      editor.run(LINES[target.type].set([target.edge], false));
    } else if (target.type === 'ferry') editor.run(removeFerries([target.ferry.id]));
    else editor.run(paintTerrain([target.field], 'land'));
  };
  at(start);
  return {
    move(point) {
      const steps = Math.max(1, Math.ceil(distance(last, point) / 1.5));
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        at({ x: last.x + (point.x - last.x) * t, y: last.y + (point.y - last.y) * t });
      }
      last = point;
    },
    end() {
      editor.erasing = null;
      editor.endStroke();
    },
  };
}
