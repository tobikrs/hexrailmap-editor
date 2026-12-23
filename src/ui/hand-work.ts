/**
 * Woran erkennt man, dass am Plan von Hand gearbeitet wurde? Kartenmodus, Generator und Beispiele
 * merken sich die Kennung dessen, was sie geliefert haben; alles andere gilt als eigene Arbeit.
 */
import { serializePlan } from '../core/file.ts';
import type { Plan } from '../core/plan.ts';

const KEY = 'dampfross.fertiger-plan';

/** FNV-1a über die Plandatei. Der Titel zählt nicht: Umbenennen ist keine Arbeit an der Karte. */
export function markOf(plan: Plan): string {
  const text = serializePlan({ ...plan, title: '' });
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return `${text.length}-${(hash >>> 0).toString(36)}`;
}

/** Ein Plan ohne Inhalt ist schnell wieder angelegt. */
export const isBlank = (plan: Plan): boolean =>
  plan.terrain.every((t) => t === 'land') &&
  plan.places.length + plan.ferries.length + plan.rivers.size + plan.borders.size === 0;

export const isHandWork = (plan: Plan, pristine: string): boolean => !isBlank(plan) && markOf(plan) !== pristine;

export function pristineMark(): string {
  try {
    // Beim Rendern ohne Browser gibt es keinen Speicher.
    return typeof window === 'undefined' ? '' : (localStorage.getItem(KEY) ?? '');
  } catch {
    // Ohne Speicher gilt nach dem Neuladen alles als eigene Arbeit.
    return '';
  }
}

export function rememberPristine(plan: Plan): string {
  const mark = markOf(plan);
  try {
    localStorage.setItem(KEY, mark);
  } catch {
    // siehe oben
  }
  return mark;
}
