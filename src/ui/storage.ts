/**
 * Saved copy in the browser. No plan vanishes without a trace: displaced ones are under “Frühere Pläne”
 * (earlier plans).
 */
import { get, set, update } from 'idb-keyval';
import { parsePlan, serializePlan } from '../core/file.ts';
import type { Plan } from '../core/plan.ts';

const CURRENT = 'aktueller-plan';
const EARLIER = 'fruehere-plaene';
/** In `localStorage`, because it writes immediately when the page is closed. */
const URGENT = 'dampfross-ungesichert';
const MAX_EARLIER = 10;

/** A displaced plan as file content; it may be unreadable. */
export interface EarlierPlan {
  text: string;
  /** Time of displacement in milliseconds. */
  at: number;
  /** Window that has displaced another's saved copy. */
  window?: string;
}

/** Last state of a page that was closed before saving. */
interface Urgent {
  /** Saved copy it builds on. */
  base: string | undefined;
  text: string;
  replaced: string[];
}

export const loadEarlier = async (): Promise<EarlierPlan[]> => (await get<EarlierPlan[]>(EARLIER)) ?? [];

async function keep(texts: readonly string[], owner?: string): Promise<void> {
  if (texts.length === 0) return;
  const added = texts.map((text) => ({ text, at: Date.now(), ...(owner && { window: owner }) }));
  await update<EarlierPlan[]>(EARLIER, (old = []) => {
    // If two windows alternate, only the last displaced state remains per window.
    const others = old.filter((e) => !texts.includes(e.text) && !(owner && e.window === owner));
    return [...added.reverse(), ...others].slice(0, MAX_EARLIER);
  });
}

/** An empty plan is back with two clicks and needs no place in the list. */
const isBlank = (plan: Plan): boolean =>
  plan.places.length + plan.ferries.length + plan.rivers.size + plan.borders.size + plan.rim.size === 0 &&
  plan.terrain.every((t) => t === plan.terrain[0]);

export class Autosave {
  // `crypto.randomUUID` is missing when the app does not run over localhost or https.
  readonly #window = `${Date.now()}-${Math.random()}`;
  /** What this window last saw in the saved copy or wrote there. */
  #seen: string | undefined;

  /** State from last time, `null` on the first visit. Throws if the saved copy is unreadable. */
  async load(): Promise<Plan | null> {
    this.#seen = await get<string>(CURRENT);
    const urgent = takeUrgent();
    if (urgent) await keep(urgent.replaced);
    if (urgent && urgent.text !== this.#seen) {
      if (urgent.base === this.#seen) return parsePlan(urgent.text);
      // Meanwhile another window has saved, its state is newer.
      await keep([urgent.text]);
    }
    if (this.#seen === undefined) return null;
    try {
      return parsePlan(this.#seen);
    } catch (error) {
      await keep([this.#seen]);
      throw error;
    }
  }

  /**
   * Saves the plan. `replaced` are plans it has replaced. `true` if another window had saved in between; its
   * state goes to the earlier plans.
   */
  async write(plan: Plan, replaced: readonly Plan[]): Promise<boolean> {
    const text = serializePlan(plan);
    const stored = await get<string>(CURRENT);
    const foreign = stored !== undefined && stored !== this.#seen && stored !== text;
    await keep(worthKeeping(replaced));
    if (foreign) await keep([stored], this.#window);
    await set(CURRENT, text);
    this.#seen = text;
    clearUrgent();
    return foreign;
  }

  /** When the page is closed: the usual saving would no longer finish. */
  writeNow(plan: Plan, replaced: readonly Plan[]): void {
    const urgent: Urgent = {
      base: this.#seen,
      text: serializePlan(plan),
      replaced: worthKeeping(replaced),
    };
    try {
      localStorage.setItem(URGENT, JSON.stringify(urgent));
    } catch (error) {
      console.warn('Letzte Änderung nicht gesichert', error);
    }
  }
}

const worthKeeping = (plans: readonly Plan[]): string[] =>
  plans.filter((plan) => !isBlank(plan)).map(serializePlan);

function takeUrgent(): Urgent | null {
  try {
    const text = localStorage.getItem(URGENT);
    return text === null ? null : (JSON.parse(text) as Urgent);
  } catch {
    return null;
  }
}

function clearUrgent(): void {
  try {
    localStorage.removeItem(URGENT);
  } catch {
    // Without `localStorage` there is nothing there either.
  }
}

export function download(data: BlobPart, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
