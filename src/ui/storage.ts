/** Sicherung im Browser. Kein Plan verschwindet ohne Spur: Verdrängte liegen unter „Frühere Pläne“. */
import { get, set, update } from 'idb-keyval';
import { parsePlan, serializePlan } from '../core/file.ts';
import type { Plan } from '../core/plan.ts';

const CURRENT = 'aktueller-plan';
const EARLIER = 'fruehere-plaene';
/** Im `localStorage`, weil es beim Schließen der Seite sofort schreibt. */
const URGENT = 'dampfross-ungesichert';
const MAX_EARLIER = 10;

/** Ein verdrängter Plan als Dateiinhalt; er kann unlesbar sein. */
export interface EarlierPlan {
  text: string;
  /** Zeitpunkt des Verdrängens in Millisekunden. */
  at: number;
  /** Fenster, das die Sicherung eines anderen verdrängt hat. */
  window?: string;
}

/** Letzter Stand einer Seite, die vor dem Sichern geschlossen wurde. */
interface Urgent {
  /** Sicherung, auf der er aufbaut. */
  base: string | undefined;
  text: string;
  replaced: string[];
}

export const loadEarlier = async (): Promise<EarlierPlan[]> => (await get<EarlierPlan[]>(EARLIER)) ?? [];

async function keep(texts: readonly string[], owner?: string): Promise<void> {
  if (texts.length === 0) return;
  const added = texts.map((text) => ({ text, at: Date.now(), ...(owner && { window: owner }) }));
  await update<EarlierPlan[]>(EARLIER, (old = []) => {
    // Wechseln sich zwei Fenster ab, bleibt je Fenster nur der letzte verdrängte Stand.
    const others = old.filter((e) => !texts.includes(e.text) && !(owner && e.window === owner));
    return [...added.reverse(), ...others].slice(0, MAX_EARLIER);
  });
}

/** Ein leerer Plan ist mit zwei Klicks wieder da und braucht keinen Platz in der Liste. */
const isBlank = (plan: Plan): boolean =>
  plan.places.length + plan.ferries.length + plan.rivers.size + plan.borders.size + plan.rim.size === 0 &&
  plan.terrain.every((t) => t === plan.terrain[0]);

export class Autosave {
  // `crypto.randomUUID` fehlt, wenn die App nicht über localhost oder https läuft.
  readonly #window = `${Date.now()}-${Math.random()}`;
  /** Was dieses Fenster zuletzt in der Sicherung gesehen oder dorthin geschrieben hat. */
  #seen: string | undefined;

  /** Stand vom letzten Mal, `null` beim ersten Besuch. Wirft bei unlesbarer Sicherung. */
  async load(): Promise<Plan | null> {
    this.#seen = await get<string>(CURRENT);
    const urgent = takeUrgent();
    if (urgent) await keep(urgent.replaced);
    if (urgent && urgent.text !== this.#seen) {
      if (urgent.base === this.#seen) return parsePlan(urgent.text);
      // Inzwischen hat ein anderes Fenster gesichert, dessen Stand ist neuer.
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
   * Sichert den Plan. `replaced` sind Pläne, die er ersetzt hat. `true`, wenn ein anderes Fenster
   * dazwischen gesichert hatte; dessen Stand kommt zu den früheren Plänen.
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

  /** Beim Schließen der Seite: Das übliche Sichern käme nicht mehr zum Ende. */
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
    // Ohne `localStorage` steht dort auch nichts.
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
