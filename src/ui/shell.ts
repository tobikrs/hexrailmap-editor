import type { Snippet } from 'svelte';
import type { Finding } from '../core/check.ts';
import type { Format } from '../core/formats.ts';
import type { Point } from '../core/hex.ts';
import { TERRAIN_NAMES, type Terrain } from '../core/plan.ts';
import type { Editor } from './editor.svelte.ts';
import type { IconName } from './Icon.svelte';
import type { Tool } from './tools.ts';

/** What map mode starts with. */
export interface MapStart {
  /** Search for this place right away. */
  place?: string;
  /** The cursor is in the place search. */
  search?: boolean;
}

/** State and actions that `App.svelte` passes to the user interface. */
export interface Shell {
  readonly editor: Editor;
  /** No plan chosen yet: the user interface shows its start view. */
  readonly starting: boolean;
  /** The next step, or why it is not possible here. */
  readonly hint: string;
  /** Field under the pointer. */
  readonly hoverText: string;
  readonly findings: Finding[];
  readonly saved: { text: string; failed: boolean };
  readonly zoom: number;
  readonly dropping: boolean;
  readonly anchor: Anchor | null;
  readonly actions: Record<ActionId, Action>;
  /** An entry with `checked` is a switch. */
  readonly fileEntries: { label: string; keys?: string; checked?: boolean; run: () => void }[];
  startBlank(): void;
  /** Opens “Neuer Plan”, optionally with a format preselected. */
  openNew(format?: Format): void;
  showExamples(): void;
  /** Opens map mode: the way to a plan from real landscape. */
  openMap(start?: MapStart): void;
  openFile(): void;
  /** Opens “Über, Quellen, Datenschutz” (about). */
  openAbout(): void;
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
  /** What the bars cover on each side; nothing if omitted. */
  inset?: Partial<Insets>;
  /** Free table around the paper in pixels. */
  margin?: number;
  /** What an open list on the right covers, measured from the edge. */
  cover?: number;
}

/** Distances to the edge of the map area in pixels. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Centre of the selection on the map area in pixels and its half diameter. */
export interface Anchor extends Point {
  reach: number;
}

export type ActionId = 'undo' | 'redo' | 'places' | 'check' | 'save' | 'map' | 'print' | 'help';

export interface Action {
  name: string;
  /** In full with keyboard shortcut, for the tooltip. */
  title: string;
  icon: IconName;
  disabled: boolean;
  /** Only for toggles. */
  pressed?: boolean;
  /** Count of open points. */
  count?: number;
  /** Addition for screen readers. */
  detail?: string;
  testId?: string;
  run: () => void;
}

export const TERRAIN_TOOLS = ['brush', 'fill'];
export const BRUSH_SIZES = [
  { size: 1, name: 'Schmal', title: '1 Feld breit (# wechselt)' },
  { size: 3, name: 'Breit', title: '3 Felder breit (# wechselt)' },
] as const;

/** Choosing terrain means wanting to paint, except when filling. */
export function pickTerrain(editor: Editor, terrain: Terrain): void {
  editor.terrain = terrain;
  if (editor.tool !== 'fill') editor.setTool('brush');
}

export function pickBrushSize(editor: Editor, size: 1 | 3): void {
  editor.brushSize = size;
  editor.setTool('brush');
}

/** Common properties of the buttons; the user interface decides the appearance. */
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
