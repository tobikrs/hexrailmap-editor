import { brushFields, connectedArea } from '../core/commands.ts';
import { findFerryPath, isShore } from '../core/ferries.ts';
import {
  edgeAt,
  fieldKey,
  parseField,
  type EdgeKey,
  type FieldKey,
  type Point,
} from '../core/hex.ts';
import {
  canBuildOn,
  isWater,
  placeAt,
  TERRAIN_NAMES,
  terrainOf,
  type Plan,
  type Terrain,
} from '../core/plan.ts';
import { ferryPoints } from '../render/scene.ts';
import { eraseTarget, type Erasing, ferryNear, LINE_REACH, LINES, placeNear, RIM_HINT, whereAllowed } from './pointer.ts';
import { TOOLS, type ToolId } from './tools.ts';

/** Was ein Klick an dieser Stelle treffen würde. */
export interface Preview {
  /**
   * `paint` färbt um, `add` legt an, `pick` wählt Vorhandenes, `remove` löscht,
   * `blocked` geht hier nicht.
   */
  kind: 'paint' | 'add' | 'pick' | 'remove' | 'blocked';
  /** Umrandete Felder. */
  fields: FieldKey[];
  /** Felder, die mitgefärbt werden, ohne eigenen Umriss. */
  area?: FieldKey[];
  edge?: EdgeKey;
  /** Verlauf einer Fähre in Planmillimetern. */
  route?: Point[];
  /** Warum es hier nicht geht, für die Statuszeile. */
  reason?: string;
}

interface State {
  plan: Plan;
  tool: ToolId;
  terrain: Terrain;
  brushSize: 1 | 3;
  ferryStart: FieldKey | null;
  erasing: Erasing | null;
}

/** Werkzeuge, die einen Punkt treffen und nicht nur ein Feld. */
export const aimsAtPoint = (tool: ToolId): boolean =>
  tool === 'select' || tool === 'river' || tool === 'border' || tool === 'eraser';

export function previewPoint({ plan, tool, erasing }: State, point: Point, remove: boolean): Preview | null {
  if (tool === 'river' || tool === 'border') {
    const { layer, canCarry, blocked } = LINES[tool];
    const { key, distance } = edgeAt(point);
    if (distance > LINE_REACH) return null;
    if (plan[layer].has(key)) return { kind: 'remove', fields: [], edge: key };
    if (remove) return null;
    return canCarry(plan, key)
      ? { kind: 'add', fields: [], edge: key }
      : { kind: 'blocked', fields: [], edge: key, reason: blocked };
  }
  if (tool === 'eraser') {
    const target = eraseTarget(plan, point, erasing);
    if (!target) return null;
    if (target.type === 'place') return { kind: 'remove', fields: [target.place.field] };
    if (target.type === 'river' || target.type === 'border') return { kind: 'remove', fields: [], edge: target.edge };
    if (target.type === 'field') return { kind: 'remove', fields: [fieldKey(target.field.col, target.field.row)] };
    return { kind: 'remove', fields: [], route: ferryPoints(plan, target.ferry) };
  }
  const place = placeNear(plan, point);
  if (place) return { kind: 'pick', fields: [place.field] };
  const ferry = ferryNear(plan, point);
  return ferry ? { kind: 'pick', fields: [], route: ferryPoints(plan, ferry) } : null;
}

export function previewField(state: State, field: FieldKey): Preview | null {
  const { plan, tool } = state;
  const at = parseField(field);
  switch (tool) {
    case 'brush':
      return {
        kind: 'paint',
        fields: brushFields(plan, at, state.brushSize).map((f) => fieldKey(f.col, f.row)),
      };
    case 'fill':
      return {
        kind: 'paint',
        fields: [field],
        area: connectedArea(plan, at).map((f) => fieldKey(f.col, f.row)),
      };
    case 'town':
    case 'special':
    case 'dot':
      if (!terrainOf(plan, field)) return { kind: 'blocked', fields: [field], reason: RIM_HINT };
      if (placeAt(plan, field)) return { kind: 'pick', fields: [field] };
      return canBuildOn(terrainOf(plan, field))
        ? { kind: 'add', fields: [field] }
        : { kind: 'blocked', fields: [field], reason: whereAllowed(tool) };
    case 'ferry':
      if (!terrainOf(plan, field)) return { kind: 'blocked', fields: [field], reason: RIM_HINT };
      return ferryPreview(state, field);
    default:
      return null;
  }
}

function ferryPreview({ plan, ferryStart }: State, field: FieldKey): Preview {
  if (!isShore(plan, field)) {
    return { kind: 'blocked', fields: [field], reason: 'Häfen liegen auf einem Landfeld direkt am Wasser.' };
  }
  if (!ferryStart || ferryStart === field) return { kind: 'add', fields: [field] };
  const path = findFerryPath(plan, ferryStart, field);
  if (!path) return { kind: 'blocked', fields: [field], reason: 'Dorthin führt kein Weg über Wasser.' };
  const route = ferryPoints(plan, { id: '', from: ferryStart, to: field, path });
  return { kind: 'add', fields: [field], route };
}

/** Der nächste Schritt für die Statuszeile. */
export function nextStep(state: State, selected: 'place' | 'ferry' | null): string {
  const { tool, ferryStart, terrain, plan } = state;
  if (tool === 'ferry') {
    if (ferryStart) return 'Zweiten Hafen anklicken. Escape bricht ab.';
    if (!plan.terrain.some(isWater)) return 'Fähren brauchen Wasser. Male zuerst Meer oder einen See.';
  }
  if ((tool === 'town' || tool === 'special' || tool === 'dot') && selected === 'place') {
    return 'Namen eintippen und mit der Eingabetaste bestätigen. Oder gleich das nächste Feld anklicken.';
  }
  if (tool === 'select' && selected === 'place') return 'Ziehen verschiebt den Ort, Entf löscht ihn.';
  if (tool === 'select' && selected === 'ferry') return 'Entf löscht die Fähre.';
  if (tool === 'fill') return `Fläche anklicken, sie wird ganz zu ${TERRAIN_NAMES[terrain]}. Gelände mit 1–4 wählen.`;
  return TOOLS.find((t) => t.id === tool)?.hint ?? '';
}
