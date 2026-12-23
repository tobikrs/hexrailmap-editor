import type { Command } from './commands.ts';
import type { Plan } from './plan.ts';

interface Step {
  label: string;
  before: Plan;
  after: Plan;
}

/**
 * Verlauf mit Rückgängig und Wiederholen. Pläne sind unveränderlich und teilen sich Daten,
 * darum genügt es, je Schritt den Plan davor und danach zu merken.
 */
export class History {
  #plan: Plan;
  #done: Step[] = [];
  #undone: Step[] = [];
  #stroke: { label: string; before: Plan } | null = null;
  readonly #limit: number;

  constructor(plan: Plan, limit = 300) {
    this.#plan = plan;
    this.#limit = limit;
  }

  get plan(): Plan {
    return this.#plan;
  }
  get undoLabel(): string | null {
    return this.#done.at(-1)?.label ?? null;
  }
  get redoLabel(): string | null {
    return this.#undone.at(-1)?.label ?? null;
  }
  get inStroke(): boolean {
    return this.#stroke !== null;
  }

  /** Führt einen Befehl aus. `false`, wenn sich nichts geändert hat. Im Strich zählt er zum Strich. */
  run(command: Command): boolean {
    const before = this.#plan;
    const after = command.apply(before);
    if (after === before) return false;
    this.#plan = after;
    if (!this.#stroke) this.#record({ label: command.label, before, after });
    return true;
  }

  /** Alles bis `endStroke` wird ein einziger Rückgängig-Schritt. */
  beginStroke(label: string): void {
    this.endStroke();
    this.#stroke = { label, before: this.#plan };
  }

  /** Setzt den laufenden Strich neu: Befehl auf den Stand vor dem Strich anwenden. */
  redraw(command: Command): void {
    if (this.#stroke) this.#plan = command.apply(this.#stroke.before);
  }

  endStroke(): void {
    const stroke = this.#stroke;
    this.#stroke = null;
    if (stroke && stroke.before !== this.#plan) this.#record({ ...stroke, after: this.#plan });
  }

  /** Beendet den Strich ohne Rückgängig-Schritt, z. B. beim Wiederherstellen nach dem Start. */
  commitSilently(): void {
    this.#stroke = null;
  }

  cancelStroke(): void {
    if (this.#stroke) this.#plan = this.#stroke.before;
    this.#stroke = null;
  }

  undo(): boolean {
    this.endStroke();
    const step = this.#done.pop();
    if (!step) return false;
    this.#undone.push(step);
    this.#plan = step.before;
    return true;
  }

  redo(): boolean {
    this.endStroke();
    const step = this.#undone.pop();
    if (!step) return false;
    this.#done.push(step);
    this.#plan = step.after;
    return true;
  }

  #record(step: Step): void {
    this.#done.push(step);
    if (this.#done.length > this.#limit) this.#done.shift();
    this.#undone = [];
  }
}
