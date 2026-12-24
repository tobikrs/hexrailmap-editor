import {
  removeFerries,
  removePlaces,
  replacePlan,
  type Command,
} from '../core/commands.ts';
import { DEFAULT_COLS, DEFAULT_ROWS, type FieldKey } from '../core/hex.ts';
import { History } from '../core/history.ts';
import {
  createPlan,
  type Ferry,
  type GeoReference,
  type Place,
  type Plan,
  type Terrain,
} from '../core/plan.ts';
import { isHandWork, rememberPristine, pristineMark } from './hand-work.ts';
import type { Erasing } from './pointer.ts';
import type { ToolId } from './tools.ts';

export type Selection = { type: 'place' | 'ferry'; id: string } | null;
export interface Message {
  text: string;
  kind: 'info' | 'error';
  /** Technical side of a fault of the app: the message then offers to report it, and stays until closed. */
  detail?: string;
}

/** State of the user interface. The plan changes only via commands. */
export class Editor {
  readonly #history = new History(createPlan(DEFAULT_COLS, DEFAULT_ROWS));

  plan = $state.raw<Plan>(this.#history.plan);
  undoLabel = $state<string | null>(null);
  redoLabel = $state<string | null>(null);

  tool = $state<ToolId>('brush');
  terrain = $state<Terrain>('hill');
  brushSize = $state<1 | 3>(1);
  selection = $state.raw<Selection>(null);
  /** Opened list on the right, independent of the selection. */
  panel = $state<'places' | 'check' | null>(null);
  /** First end of a ferry that is being created. */
  ferryStart = $state<FieldKey | null>(null);
  /** What the current drag with the eraser removes, `null` before the first hit. */
  erasing = $state<Erasing | null>(null);
  message = $state.raw<Message | null>(null);
  /** Counts up when the name field should get the focus. */
  nameRequest = $state(0);
  /** Field that should move into the visible area. */
  reveal = $state.raw<{ field: FieldKey } | null>(null);
  /** Counts up when the map should be fitted anew. */
  fitRequest = $state(0);
  /** How strongly the real map shows through, 0..1. Only effective for plans with a geo reference. */
  mapOpacity = $state(0);
  /** State of the file saved or loaded last. */
  filePlan = $state.raw<Plan | null>(null);
  /** Plans replaced since the last save; saving keeps them and empties the list. */
  replaced: Plan[] = [];
  /** Spot visited last in map mode; it opens there again if the plan has no map reference. */
  mapSpot: GeoReference | null = null;
  /** Fingerprint of the last plan from map mode or an example. */
  #pristine = $state(pristineMark());
  /** The plan has been worked on by hand: replacing it should not happen unnoticed. */
  readonly handWork = $derived.by(() => isHandWork(this.plan, this.#pristine));

  readonly selectedPlace = $derived.by((): Place | undefined =>
    this.selection?.type === 'place'
      ? this.plan.places.find((p) => p.id === this.selection?.id)
      : undefined,
  );
  readonly selectedFerry = $derived.by((): Ferry | undefined =>
    this.selection?.type === 'ferry'
      ? this.plan.ferries.find((f) => f.id === this.selection?.id)
      : undefined,
  );

  #messageTimer: ReturnType<typeof setTimeout> | undefined;

  run(command: Command): boolean {
    const changed = this.#history.run(command);
    this.#sync();
    return changed;
  }
  beginStroke(label: string): void {
    this.#history.beginStroke(label);
  }
  redrawStroke(command: Command): void {
    this.#history.redraw(command);
    this.#sync();
  }
  endStroke(): void {
    this.#history.endStroke();
    this.#sync();
  }
  cancelStroke(): void {
    this.#history.cancelStroke();
    this.#sync();
  }
  undo(): void {
    this.#travel(() => this.#history.undo());
  }
  redo(): void {
    this.#travel(() => this.#history.redo());
  }

  /** Whole plan as one step: new plan, loaded file, example, map mode. */
  replace(plan: Plan, label: string): void {
    this.replaced.push(this.plan);
    this.selection = null;
    this.ferryStart = null;
    this.run(replacePlan(plan, label));
    this.fitRequest++;
  }

  /** The current plan comes finished from a source, nobody has worked on it yet. */
  markPristine(): void {
    this.#pristine = rememberPristine(this.plan);
  }

  /** Restored state at start, without an undo step. */
  restore(plan: Plan): void {
    const history = this.#history;
    history.beginStroke('');
    history.redraw(replacePlan(plan));
    history.commitSilently();
    this.#sync();
    this.fitRequest++;
  }

  /** Selects a place or a ferry and moves the spot into view. */
  jumpTo(target: { type: 'place' | 'ferry'; id: string; field: FieldKey }): void {
    this.setTool('select');
    this.selection = { type: target.type, id: target.id };
    this.reveal = { field: target.field };
  }

  setTool(tool: ToolId): void {
    this.tool = tool;
    this.ferryStart = null;
    if (tool !== 'select' && tool !== 'hand') this.selection = null;
  }

  deleteSelection(): void {
    const { selection } = this;
    if (!selection) return;
    this.selection = null;
    this.run(
      selection.type === 'place' ? removePlaces([selection.id]) : removeFerries([selection.id]),
    );
  }

  notify(text: string, kind: Message['kind'] = 'info', detail?: string): void {
    clearTimeout(this.#messageTimer);
    this.message = { text, kind, ...(detail !== undefined && { detail }) };
    if (detail !== undefined) return;
    this.#messageTimer = setTimeout(() => (this.message = null), kind === 'error' ? 12_000 : 5_000);
  }
  dismissMessage(): void {
    clearTimeout(this.#messageTimer);
    this.message = null;
  }

  #travel(move: () => boolean): void {
    const before = this.plan;
    if (!move()) return;
    this.#sync();
    this.ferryStart = null;
    if (before.cols !== this.plan.cols || before.rows !== this.plan.rows) this.fitRequest++;
  }

  #sync(): void {
    this.plan = this.#history.plan;
    this.undoLabel = this.#history.undoLabel;
    this.redoLabel = this.#history.redoLabel;
  }
}
