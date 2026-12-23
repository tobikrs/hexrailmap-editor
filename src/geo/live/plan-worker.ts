/**
 * Rechnet den fertigen Plan zu einem Ausschnitt der Vorschau, in einem eigenen Worker, damit das
 * Bild flüssig bleibt. Ein neuer Auftrag verwirft den vorigen. Den Worker selbst startet
 * `ui/plan-worker.ts`.
 */
import type { Plan } from '../../core/plan.ts';
import { countriesIn } from '../borders.ts';
import { planSettings, type GenerateOptions } from '../generate/types.ts';
import type { Stats } from '../generate/index.ts';
import { GeoLoadError, type Services } from '../load.ts';
import { planSources } from '../sources.ts';
import { remoteFiles, type FilePort } from './files.ts';
import type { Lands } from './lands.ts';
import { finishPlan, loadPlanData, type PlanPart } from './plan.ts';

export interface PlanResult {
  plan: Plan;
  notes: string[];
  stats: Stats;
}

export type PlanRequest =
  /** Mit dem Anschluss zum Kachelspeicher der Vorschau; vor dem ersten Auftrag. */
  | { type: 'files' }
  /** `options` müssen für Heimatland, Hügel und Flüsse dieselben sein wie in der `View`, aus der `part` stammt. */
  | { type: 'plan'; id: number; part: PlanPart; options: GenerateOptions; pxPerMm: number }
  /** Den letzten Plan in neuer Größe zeichnen. */
  | { type: 'draw'; pxPerMm: number }
  | { type: 'stop' };

export type PlanMessage<Image = ImageBitmap> =
  | ({ type: 'plan'; id: number; image: Image } & PlanResult)
  | { type: 'error'; id: number; message: string };

export async function makePlan(
  part: PlanPart,
  options: GenerateOptions,
  services: Services,
  lands: () => Promise<Lands>,
  signal?: AbortSignal,
): Promise<PlanResult> {
  const { frame, coast } = part;
  const { home } = options;
  const shapes = coast || home ? lands() : null;
  const countries = home ? countriesIn((await shapes)!, frame) : [];
  const [data, known] = await Promise.all([
    loadPlanData(frame, services, { countries, home, ...(signal && { signal }) }),
    shapes,
  ]);
  signal?.throwIfAborted();
  const { plan, notes, stats } = finishPlan(data, options, part, known);
  const { lat, lon, metersPerField } = frame;
  // Die Hügel stammen aus den Höhen der Vorschau, auch wenn hier keine mehr geladen werden.
  const sources = planSources(frame, { elevation: true, borders: home !== null });
  return { plan: { ...plan, geo: { lat, lon, metersPerField }, sources, settings: planSettings(options) }, notes, stats };
}

export interface PlanPort<Image> {
  postMessage(message: PlanMessage<Image>): void;
  onmessage: ((event: MessageEvent<PlanRequest>) => void) | null;
}

export interface PlanInput<Image> {
  decodePng: Services['decodePng'];
  lands: () => Promise<Lands>;
  draw: (plan: Plan, pxPerMm: number) => Promise<Image>;
}

export function servePlans<Image>(port: PlanPort<Image>, input: PlanInput<Image>): void {
  let services: Services | null = null;
  let running: AbortController | null = null;
  let last: ({ id: number } & PlanResult) | null = null;
  let size = 1;

  const show = async (made: { id: number } & PlanResult, signal?: AbortSignal) => {
    const image = await input.draw(made.plan, size);
    if (!signal?.aborted) port.postMessage({ type: 'plan', ...made, image });
  };

  port.onmessage = (event) => {
    const request = event.data;
    if (request.type === 'files') {
      services = { get: remoteFiles(event.ports[0] as FilePort), decodePng: input.decodePng };
      return;
    }
    if (request.type === 'draw') {
      size = request.pxPerMm;
      if (last) void show(last);
      return;
    }
    running?.abort();
    running = null;
    if (request.type !== 'plan') return;
    const { id, part, options } = request;
    size = request.pxPerMm;
    const current = (running = new AbortController());
    void (async () => {
      try {
        const made = { id, ...(await makePlan(part, options, services!, input.lands, current.signal)) };
        last = made;
        await show(made, current.signal);
      } catch (error) {
        if (current.signal.aborted) return;
        console.warn('Plan nicht berechnet', error);
        // Die übrigen Anfragen dieses Auftrags braucht niemand mehr.
        current.abort();
        const message = error instanceof GeoLoadError ? error.message : 'Aus diesem Ausschnitt ließ sich kein Plan berechnen.';
        port.postMessage({ type: 'error', id, message });
      }
    })();
  };
}
