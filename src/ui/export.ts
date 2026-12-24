import type { Plan } from '../core/plan.ts';
import type { FontName, Sheet } from '../render/shapes.ts';
import { buildImage } from '../render/sheet.ts';
import { sheetToSvg } from '../render/svg.ts';
import {
  buildPages,
  buildShopSheet,
  buildShopSupplements,
  type PrintOptions,
  type ShopOptions,
} from '../render/tiling.ts';
import { FONT_FACES, FONT_URLS } from './fonts.ts';

const NAMES = Object.keys(FONT_URLS) as FontName[];

async function loadFonts(): Promise<Record<FontName, Uint8Array>> {
  const files = await Promise.all(
    NAMES.map(async (name) => {
      const response = await fetch(FONT_URLS[name]);
      if (!response.ok) throw new Error(`Schrift ${name}: HTTP ${response.status}`);
      return [name, new Uint8Array(await response.arrayBuffer())] as const;
    }),
  );
  return Object.fromEntries(files) as Record<FontName, Uint8Array>;
}

export async function exportPdf(plan: Plan, options: PrintOptions): Promise<Uint8Array> {
  // Die PDF-Bibliothek ist groß und wird erst beim Drucken geladen.
  const [{ renderPdf }, fonts] = await Promise.all([import('../render/pdf.ts'), loadFonts()]);
  return renderPdf(buildPages(plan, options), fonts, plan.title);
}

/**
 * The print shop variant: one page with bleed, colours in CMYK. The supplement is a file of its own,
 * because it is printed on other paper.
 */
export async function exportShopPdf(
  plan: Plan,
  options: ShopOptions & { part: 'map' | 'supplement' },
): Promise<Uint8Array> {
  const [{ renderPdf }, { cmykColors }, fonts] = await Promise.all([
    import('../render/pdf.ts'),
    import('../render/cmyk.ts'),
    loadFonts(),
  ]);
  const sheets = options.part === 'map' ? [buildShopSheet(plan, options)] : buildShopSupplements(plan, options);
  return renderPdf(sheets, fonts, plan.title, { cmyk: cmykColors(plan, options) });
}

/** SVG mit eingebetteter Schrift, damit es überall gleich aussieht. */
async function standaloneSvg(sheet: Sheet): Promise<string> {
  const fonts = await loadFonts();
  const css = NAMES.map((name) => {
    const { weight, style } = FONT_FACES[name];
    return (
      `@font-face{font-family:'Fira Sans';font-weight:${weight};font-style:${style};` +
      `src:url(data:font/ttf;base64,${toBase64(fonts[name])})}`
    );
  }).join('');
  return sheetToSvg(sheet, css);
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export const exportSvg = (plan: Plan, inkSaving: boolean): Promise<string> =>
  standaloneSvg(buildImage(plan, { inkSaving }));

/** Grenzen der Zeichenfläche in Chrome und Firefox, mit etwas Abstand. */
const MAX_SIDE = 16_000;
const MAX_AREA = 200_000_000;

export async function exportPng(
  plan: Plan,
  inkSaving: boolean,
  wantedDpi = 300,
): Promise<{ blob: Blob; dpi: number }> {
  const sheet = buildImage(plan, { inkSaving });
  const inches = [sheet.width / 25.4, sheet.height / 25.4] as const;
  const dpi = Math.floor(
    Math.min(
      wantedDpi,
      MAX_SIDE / Math.max(...inches),
      Math.sqrt(MAX_AREA / (inches[0] * inches[1])),
    ),
  );
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(inches[0] * dpi);
  canvas.height = Math.round(inches[1] * dpi);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Kein 2D-Kontext');

  const url = URL.createObjectURL(new Blob([await standaloneSvg(sheet)], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
  } finally {
    URL.revokeObjectURL(url);
  }
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
  if (!blob) throw new Error('Bild ließ sich nicht erzeugen');
  return { blob, dpi };
}
