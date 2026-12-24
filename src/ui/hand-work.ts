/**
 * How can one tell that the plan has been worked on by hand? Map mode, generator and examples remember the
 * fingerprint of what they delivered; everything else counts as own work.
 */
import { serializePlan } from '../core/file.ts';
import type { Plan } from '../core/plan.ts';

const KEY = 'dampfross.fertiger-plan';

/** FNV-1a over the plan file. The title does not count: renaming is not work on the map. */
export function markOf(plan: Plan): string {
  const text = serializePlan({ ...plan, title: '' });
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return `${text.length}-${(hash >>> 0).toString(36)}`;
}

/** A plan without content is quickly created again. */
export const isBlank = (plan: Plan): boolean =>
  plan.terrain.every((t) => t === 'land') &&
  plan.places.length + plan.ferries.length + plan.rivers.size + plan.borders.size === 0;

export const isHandWork = (plan: Plan, pristine: string): boolean => !isBlank(plan) && markOf(plan) !== pristine;

export function pristineMark(): string {
  try {
    // When rendering without a browser there is no storage.
    return typeof window === 'undefined' ? '' : (localStorage.getItem(KEY) ?? '');
  } catch {
    // Without storage, everything counts as own work after reloading.
    return '';
  }
}

export function rememberPristine(plan: Plan): string {
  const mark = markOf(plan);
  try {
    localStorage.setItem(KEY, mark);
  } catch {
    // see above
  }
  return mark;
}
