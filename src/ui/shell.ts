import type { Snippet } from 'svelte';
import type { Finding } from '../core/check.ts';
import type { Point } from '../core/hex.ts';
import { TERRAIN_NAMES, type Terrain } from '../core/plan.ts';
import type { Editor } from './editor.svelte.ts';
import type { IconName } from './Icon.svelte';
import type { LayoutId } from './layouts/index.ts';
import type { Tool } from './tools.ts';

/** Was jede Oberfläche bekommt: derselbe Zustand, dieselben Aktionen, nur anders angeordnet. */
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
  readonly layout: LayoutId;
  /** Die Auswahl der Oberfläche ist aufgeklappt; bleibt es beim Wechseln, damit man vergleichen kann. */
  choosing: boolean;
  switchTo(layout: LayoutId): void;
  startBlank(): void;
  /** Öffnet den Generator, auf Wunsch gleich mit der Suche nach einem Ort. */
  generate(place?: string): void;
  showExamples(): void;
  openFile(): void;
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
  onmenu?: (at: Point) => void;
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

export type ActionId = 'undo' | 'redo' | 'places' | 'check' | 'save' | 'generate' | 'print' | 'help';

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

/** Gemeinsame Eigenschaften der Schaltflächen; das Aussehen bestimmt jede Oberfläche selbst. */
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
