import type { Snippet } from 'svelte';
import type { Finding } from '../core/check.ts';
import type { Format } from '../core/formats.ts';
import type { Point } from '../core/hex.ts';
import { TERRAIN_NAMES, type Terrain } from '../core/plan.ts';
import type { Editor } from './editor.svelte.ts';
import type { IconName } from './Icon.svelte';
import type { Tool } from './tools.ts';

/** Womit der Kartenmodus beginnt. */
export interface MapStart {
  /** Gleich nach diesem Ort suchen. */
  place?: string;
  /** Der Cursor steht in der Ortssuche. */
  search?: boolean;
}

/** Zustand und Aktionen, die `App.svelte` der Oberfläche reicht. */
export interface Shell {
  readonly editor: Editor;
  /** Noch kein Plan gewählt: Die Oberfläche zeigt ihre Startansicht. */
  readonly starting: boolean;
  /** Der nächste Schritt oder warum es hier nicht geht. */
  readonly hint: string;
  /** Feld unter dem Zeiger. */
  readonly hoverText: string;
  readonly findings: Finding[];
  readonly saved: { text: string; failed: boolean };
  readonly zoom: number;
  readonly dropping: boolean;
  readonly anchor: Anchor | null;
  readonly actions: Record<ActionId, Action>;
  readonly fileEntries: { label: string; keys?: string; run: () => void }[];
  startBlank(): void;
  /** Opens „Neuer Plan“, optionally with a format preselected. */
  openNew(format?: Format): void;
  showExamples(): void;
  /** Öffnet den Kartenmodus: den Weg zu einem Plan aus echter Landschaft. */
  openMap(start?: MapStart): void;
  openFile(): void;
  /** Opens the dice panel for the open plan. */
  openDice(): void;
  zoomBy(factor: number): void;
  fit(): void;
}

export interface LayoutProps {
  shell: Shell;
  map: Snippet<[MapOptions]>;
}

export interface MapOptions {
  /** Was die Leisten je Seite verdecken; ohne Angabe nichts. */
  inset?: Partial<Insets>;
  /** Freier Tisch um das Papier in Bildpunkten. */
  margin?: number;
  /** Was eine offene Liste rechts verdeckt, vom Rand gemessen. */
  cover?: number;
}

/** Abstände zum Rand der Kartenfläche in Bildpunkten. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Mitte der Auswahl auf der Kartenfläche in Bildpunkten und ihr halber Durchmesser. */
export interface Anchor extends Point {
  reach: number;
}

export type ActionId = 'undo' | 'redo' | 'places' | 'check' | 'save' | 'map' | 'print' | 'help';

export interface Action {
  name: string;
  /** Ausführlich mit Tastenkürzel, für den Tooltip. */
  title: string;
  icon: IconName;
  disabled: boolean;
  /** Nur bei Schaltern. */
  pressed?: boolean;
  /** Zahl der offenen Punkte. */
  count?: number;
  /** Zusatz für Vorleseprogramme. */
  detail?: string;
  testId?: string;
  run: () => void;
}

export const TERRAIN_TOOLS = ['brush', 'fill'];
export const BRUSH_SIZES = [
  { size: 1, name: 'Schmal', title: '1 Feld breit (# wechselt)' },
  { size: 3, name: 'Breit', title: '3 Felder breit (# wechselt)' },
] as const;

/** Gelände wählen heißt malen wollen, außer beim Füllen. */
export function pickTerrain(editor: Editor, terrain: Terrain): void {
  editor.terrain = terrain;
  if (editor.tool !== 'fill') editor.setTool('brush');
}

export function pickBrushSize(editor: Editor, size: 1 | 3): void {
  editor.brushSize = size;
  editor.setTool('brush');
}

/** Gemeinsame Eigenschaften der Schaltflächen; das Aussehen bestimmt die Oberfläche. */
export const toolProps = ({ editor, starting }: Shell, tool: Tool) => ({
  type: 'button' as const,
  'aria-pressed': !starting && editor.tool === tool.id,
  'aria-keyshortcuts': tool.key,
  title: `${tool.title} (${tool.key})`,
  disabled: starting,
  onclick: () => editor.setTool(tool.id),
});

export const terrainProps = (
  { editor, starting }: Shell,
  { terrain, key }: { terrain: Terrain; key: string },
) => ({
  type: 'button' as const,
  'aria-pressed': !starting && TERRAIN_TOOLS.includes(editor.tool) && editor.terrain === terrain,
  'aria-keyshortcuts': key,
  title: `${TERRAIN_NAMES[terrain]} (${key})`,
  disabled: starting,
  onclick: () => pickTerrain(editor, terrain),
});

export const sizeProps = (
  { editor, starting }: Shell,
  { size, title }: (typeof BRUSH_SIZES)[number],
) => ({
  type: 'button' as const,
  'aria-pressed': !starting && editor.tool === 'brush' && editor.brushSize === size,
  title,
  disabled: starting,
  onclick: () => pickBrushSize(editor, size),
});
