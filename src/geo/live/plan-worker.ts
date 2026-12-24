/**
 * Computes the finished plan for an excerpt of the preview, in a worker of its own, so that the picture stays
 * smooth. A new job discards the previous one. The worker itself is started by `ui/plan-worker.ts`.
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
  /** With the connection to the tile store of the preview; before the first job. */
  | { type: 'files' }
  /**
   * `options` must be the same for home country, hills and rivers as in the `View` that `part` comes from.
   */
  | { type: 'plan'; id: number; part: PlanPart; options: GenerateOptions; pxPerMm: number }
  /** Draw the last plan in a new size. */
  | { type: 'draw'; pxPerMm: number }
  | { type: 'stop' };

export type PlanMessage<Image = ImageBitmap> =
  | ({ type: 'plan'; id: number; image: Image } & PlanResult)
  /** `detail` only for a fault of the app; without it, a service or a file did not answer. */
  | { type: 'error'; id: number; message: string; detail?: string };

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
  // The hills come from the heights of the preview, even if none are loaded here any more.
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
        // Nobody needs the other requests of this job any more.
        current.abort();
        const message = error instanceof GeoLoadError ? error.message : 'Aus diesem Ausschnitt ließ sich kein Plan berechnen.';
        const detail = error instanceof GeoLoadError ? {} : { detail: String(error) };
        port.postMessage({ type: 'error', id, message, ...detail });
      }
    })();
  };
}
