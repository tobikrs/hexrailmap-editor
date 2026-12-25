/** The place info in the app: its switch, kept in the browser, and the one source of answers until the app closes. */
import type { Place, Plan } from '../core/plan.ts';
import { createPlaceInfo, placeQueryOf, type PlaceInfo } from '../geo/place-info.ts';
import { reporting } from './reporting.svelte.ts';

const KEY = 'dampfross.ortsinfo';
const OFF = 'aus';

function stored(): boolean {
  try {
    return localStorage.getItem(KEY) !== OFF;
  } catch {
    return true;
  }
}

const source = createPlaceInfo((url, init) => fetch(url, init));

export const placeInfo = new (class {
  enabled = $state(stored());

  toggle(): void {
    this.enabled = !this.enabled;
    try {
      if (this.enabled) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, OFF);
    } catch {
      // Then the choice only lasts until the app is closed.
    }
  }

  /**
   * `null` if there is nothing to show: switched off, no real place, no article, or a service that does not
   * answer. The last is no fault of the app, so nothing is reported.
   */
  async load(plan: Plan, place: Place, signal: AbortSignal): Promise<PlaceInfo | null> {
    const query = this.enabled ? placeQueryOf(plan, place) : null;
    if (!query) return null;
    try {
      const info = await source.lookup(query, signal);
      if (info) reporting.remember(info.title, info.photo?.author ?? '', info.photo?.file ?? '');
      return info;
    } catch {
      return null;
    }
  }
})();
