/** Which failures of the generator can be reported: faults of the app, not silent services. */
import { expect, test } from 'vitest';
import { servePlans, type PlanMessage, type PlanPort } from '../../src/geo/live/plan-worker.ts';
import { DEFAULT_OPTIONS } from '../../src/geo/generate/types.ts';
import { GeoLoadError } from '../../src/geo/load.ts';

/** What the worker answers if loading the lands for a job fails with `error`. */
function answerTo(error: Error): Promise<PlanMessage> {
  return new Promise((resolve) => {
    const port: PlanPort<ImageBitmap> = { postMessage: resolve, onmessage: null };
    servePlans(port, { decodePng: () => Promise.reject(error), lands: () => Promise.reject(error), draw: () => Promise.reject(error) });
    const request = { type: 'plan', id: 1, part: { frame: {}, coast: true }, options: DEFAULT_OPTIONS, pxPerMm: 1 };
    port.onmessage!({ data: request, ports: [] } as never);
  });
}

test('a fault of the app comes with its detail', async () => {
  expect(await answerTo(new TypeError('boom'))).toMatchObject({ type: 'error', detail: 'TypeError: boom' });
});

test('what did not load comes without, so it cannot be reported', async () => {
  const answer = await answerTo(new GeoLoadError('Der Kartendienst OpenFreeMap antwortet nicht.'));
  expect(answer).toEqual({ type: 'error', id: 1, message: 'Der Kartendienst OpenFreeMap antwortet nicht.' });
});
