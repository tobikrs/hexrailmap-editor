/** Worker für den fertigen Plan im Kartenmodus: rechnet in `geo/live/` und zeichnet hier. */
import { readLands, type Lands } from '../geo/live/lands.ts';
import { servePlans, type PlanPort } from '../geo/live/plan-worker.ts';
import { inGame, planSize, type Plan } from '../core/plan.ts';
import { vertexPoint } from '../core/hex.ts';
import { outline } from '../render/outline.ts';
import { buildScene } from '../render/scene.ts';
import { polygon } from '../render/shapes.ts';
import { browserServices, loadAtlas } from './browser-services.ts';
import { registerFonts } from './fonts.ts';
import { paintShapes, tracePath } from './paint.ts';

/** Der fertige Plan als Bild, mit und ohne den blassen Kartenrand. */
export interface PlanImages {
  full: ImageBitmap;
  bare: ImageBitmap;
}

/**
 * Nur die Spielfelder. Der Zuschnitt entsteht hier einmal: Beim Schieben in jedem Bild entlang der
 * Feldkanten zu beschneiden, kostet auf der Grafikkarte viel.
 */
function withoutRim(plan: Plan, full: ImageBitmap, pxPerMm: number): ImageBitmap {
  const fields = new Path2D();
  for (const loop of outline(plan, () => true)) tracePath(fields, polygon(loop.map(vertexPoint)));
  const canvas = new OffscreenCanvas(full.width, full.height);
  const context = canvas.getContext('2d')!;
  context.scale(pxPerMm, pxPerMm);
  context.clip(fields);
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.drawImage(full, 0, 0);
  return canvas.transferToImageBitmap();
}

let lands: Promise<Lands> | null = null;
let fonts: Promise<void> | null = null;

/** Orte ohne Nummern: Die wechseln beim Verschieben meist und lenken nur ab. */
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
  paintShapes(context, buildScene({ ...plan, places }));
  const full = canvas.transferToImageBitmap();
  return { full, bare: withoutRim(plan, full, pxPerMm) };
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
