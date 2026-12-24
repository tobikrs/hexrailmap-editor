/** Worker for the finished plan in map mode: computes in `geo/live/` and draws here. */
import { readLands, type Lands } from '../geo/live/lands.ts';
import { servePlans, type PlanPort } from '../geo/live/plan-worker.ts';
import { inGame, planSize, type Plan } from '../core/plan.ts';
import { vertexPoint } from '../core/hex.ts';
import { outline } from '../render/outline.ts';
import { buildScene } from '../render/scene.ts';
import { polygon, type Shape } from '../render/shapes.ts';
import { browserServices, loadAtlas } from './browser-services.ts';
import { registerFonts } from './fonts.ts';
import { paintShapes, tracePath } from './paint.ts';

/** The finished plan as an image, with and without the pale map rim. */
export interface PlanImages {
  full: ImageBitmap;
  bare: ImageBitmap;
}

/**
 * Only the playing fields. The clipping is made here once: clipping along the field edges in every frame
 * while panning costs a lot on the graphics card. Names may reach beyond the fields and are put on top there
 * once more, otherwise they would be cut off.
 */
function withoutRim(plan: Plan, full: ImageBitmap, pxPerMm: number, shapes: readonly Shape[]): ImageBitmap {
  const fields = new Path2D();
  for (const loop of outline(plan, () => true)) tracePath(fields, polygon(loop.map(vertexPoint)));
  const canvas = new OffscreenCanvas(full.width, full.height);
  const context = canvas.getContext('2d')!;
  context.scale(pxPerMm, pxPerMm);
  context.save();
  context.clip(fields);
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.drawImage(full, 0, 0);
  context.restore();
  const outside = new Path2D(fields);
  outside.rect(0, 0, full.width / pxPerMm, full.height / pxPerMm);
  context.clip(outside, 'evenodd');
  paintShapes(context, shapes.filter((shape) => shape.type === 'text'));
  return canvas.transferToImageBitmap();
}

let lands: Promise<Lands> | null = null;
let fonts: Promise<void> | null = null;

/** Places without numbers: those mostly change while panning and only distract. */
async function draw(plan: Plan, pxPerMm: number): Promise<PlanImages> {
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
  const shapes = buildScene({ ...plan, places });
  paintShapes(context, shapes);
  const full = canvas.transferToImageBitmap();
  return { full, bare: withoutRim(plan, full, pxPerMm, shapes) };
}

servePlans(self as unknown as PlanPort<PlanImages>, {
  decodePng: browserServices.decodePng,
  lands: () => {
    lands ??= loadAtlas().then(readLands);
    lands.catch(() => (lands = null));
    return lands;
  },
  draw,
});
