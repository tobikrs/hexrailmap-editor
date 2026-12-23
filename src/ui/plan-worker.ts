/** Worker für den fertigen Plan im Kartenmodus: rechnet in `geo/live/` und zeichnet hier. */
import { readLands, type Lands } from '../geo/live/lands.ts';
import { servePlans, type PlanPort } from '../geo/live/plan-worker.ts';
import { inGame, planSize, type Plan } from '../core/plan.ts';
import { buildScene } from '../render/scene.ts';
import { browserServices, loadAtlas } from './browser-services.ts';
import { registerFonts } from './fonts.ts';
import { paintShapes } from './paint.ts';

let lands: Promise<Lands> | null = null;
let fonts: Promise<void> | null = null;

/** Orte ohne Nummern: Die wechseln beim Verschieben meist und lenken nur ab. */
async function draw(plan: Plan, pxPerMm: number): Promise<ImageBitmap> {
  fonts ??= registerFonts((self as unknown as { fonts: FontFaceSet }).fonts).catch((error: unknown) => {
    fonts = null;
    console.warn('Schrift nicht geladen', error);
  });
  await fonts;
  const places = plan.places.map((place) => (inGame(place) ? { ...place, numbers: [] } : place));
  const { width, height } = planSize(plan);
  const canvas = new OffscreenCanvas(Math.ceil(width * pxPerMm), Math.ceil(height * pxPerMm));
  const context = canvas.getContext('2d')!;
  context.scale(pxPerMm, pxPerMm);
  paintShapes(context, buildScene({ ...plan, places }));
  return canvas.transferToImageBitmap();
}

servePlans(self as unknown as PlanPort<ImageBitmap>, {
  decodePng: browserServices.decodePng,
  lands: () => {
    lands ??= loadAtlas().then(readLands);
    lands.catch(() => (lands = null));
    return lands;
  },
  draw,
});
