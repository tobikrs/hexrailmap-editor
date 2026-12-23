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
}

/** Zustand der Oberfläche. Der Plan ändert sich nur über Befehle. */
export class Editor {
  readonly #history = new History(createPlan(DEFAULT_COLS, DEFAULT_ROWS));

  plan = $state.raw<Plan>(this.#history.plan);
  undoLabel = $state<string | null>(null);
  redoLabel = $state<string | null>(null);

  tool = $state<ToolId>('brush');
  terrain = $state<Terrain>('hill');
  brushSize = $state<1 | 3>(1);
  selection = $state.raw<Selection>(null);
  /** Aufgeklappte Liste rechts, unabhängig von der Auswahl. */
  panel = $state<'places' | 'check' | null>(null);
  /** Erstes Ende einer Fähre, die gerade angelegt wird. */
  ferryStart = $state<FieldKey | null>(null);
  /** Was der laufende Zug mit dem Radierer entfernt, `null` vor dem ersten Treffer. */
  erasing = $state<Erasing | null>(null);
  message = $state.raw<Message | null>(null);
  /** Zählt hoch, wenn das Namensfeld den Fokus bekommen soll. */
  nameRequest = $state(0);
  /** Feld, das in den sichtbaren Bereich rücken soll. */
  reveal = $state.raw<{ field: FieldKey } | null>(null);
  /** Zählt hoch, wenn die Karte neu eingepasst werden soll. */
  fitRequest = $state(0);
  /** Wie stark die echte Karte durchscheint, 0..1. Wirkt nur bei Plänen mit Geo-Bezug. */
  mapOpacity = $state(0);
  /** Stand der zuletzt gespeicherten oder geladenen Datei. */
  filePlan = $state.raw<Plan | null>(null);
  /** Seit dem letzten Sichern ersetzte Pläne; die Sicherung hebt sie auf und leert die Liste. */
  replaced: Plan[] = [];
  /** Zuletzt im Kartenmodus besuchte Stelle; dort öffnet er wieder, wenn der Plan keinen Kartenbezug hat. */
  mapSpot: GeoReference | null = null;
  /** Kennung des letzten Plans aus Kartenmodus, Generator oder Beispiel. */
  #pristine = $state(pristineMark());
  /** Am Plan wurde von Hand gearbeitet: Ihn zu ersetzen, soll nicht unbemerkt geschehen. */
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

  /** Ganzer Plan als ein Schritt: neuer Plan, geladene Datei, Generator. */
  replace(plan: Plan, label: string): void {
    this.replaced.push(this.plan);
    this.selection = null;
    this.ferryStart = null;
    this.run(replacePlan(plan, label));
    this.fitRequest++;
  }

  /** Der jetzige Plan stammt fertig aus einer Quelle, noch hat niemand daran gearbeitet. */
  markPristine(): void {
    this.#pristine = rememberPristine(this.plan);
  }

  /** Wiederhergestellter Stand beim Start, ohne Rückgängig-Schritt. */
  restore(plan: Plan): void {
    const history = this.#history;
    history.beginStroke('');
    history.redraw(replacePlan(plan));
    history.commitSilently();
    this.#sync();
    this.fitRequest++;
  }

  /** Wählt einen Ort oder eine Fähre aus und rückt die Stelle ins Bild. */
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

  notify(text: string, kind: Message['kind'] = 'info'): void {
    clearTimeout(this.#messageTimer);
    this.message = { text, kind };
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
