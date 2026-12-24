import fontkit from '@pdf-lib/fontkit';
import { APP_NAME, APP_SUBTITLE } from '../core/app-name.ts';
import {
  appendBezierCurve,
  beginText,
  clip,
  closePath,
  concatTransformationMatrix,
  endPath,
  endText,
  fill,
  fillAndStroke,
  LineCapStyle,
  lineTo,
  LineJoinStyle,
  moveTo,
  PDFDocument,
  popGraphicsState,
  pushGraphicsState,
  setDashPattern,
  setFillingCmykColor,
  setFillingRgbColor,
  setFontAndSize,
  setLineCap,
  setLineJoin,
  setLineWidth,
  setStrokingCmykColor,
  setStrokingRgbColor,
  setTextMatrix,
  setTextRenderingMode,
  showText,
  stroke,
  TextRenderingMode,
  type PDFFont,
  type PDFName,
  type PDFOperator,
  type PDFPage,
} from 'pdf-lib';
import { textWidth, type FontName, type Path, type Shape, type Sheet, type TextShape } from './shapes.ts';

const POINTS_PER_MM = 72 / 25.4;

export type FontFiles = Record<FontName, Uint8Array | ArrayBuffer>;
type Fonts = Record<FontName, { font: PDFFont; key: PDFName }>;

/** Cyan, magenta, yellow and black in percent. */
export type Cmyk = readonly [c: number, m: number, y: number, k: number];

/** How the colours of the shapes are written: as they are, or as CMYK values. */
interface Paint {
  fill(hex: string): PDFOperator;
  stroke(hex: string): PDFOperator;
}

const RGB_PAINT: Paint = {
  fill: (hex) => setFillingRgbColor(...rgb(hex)),
  stroke: (hex) => setStrokingRgbColor(...rgb(hex)),
};

const cmykPaint = (color: (hex: string) => Cmyk): Paint => {
  const parts = (hex: string) => color(hex).map((percent) => percent / 100) as [number, number, number, number];
  return {
    fill: (hex) => setFillingCmykColor(...parts(hex)),
    stroke: (hex) => setStrokingCmykColor(...parts(hex)),
  };
};

/** Vector PDF, one page per sheet, fonts embedded. With `cmyk` the file holds no RGB. */
export async function renderPdf(
  sheets: readonly Sheet[],
  files: FontFiles,
  title: string,
  options: { cmyk?: (hex: string) => Cmyk } = {},
): Promise<Uint8Array> {
  const paint = options.cmyk ? cmykPaint(options.cmyk) : RGB_PAINT;
  const document = await PDFDocument.create();
  document.registerFontkit(fontkit);
  document.setTitle(title || 'Dampfross-Spielplan');
  document.setCreator(`${APP_NAME} (${APP_SUBTITLE})`);
  document.setLanguage('de-DE');
  // Embed fonts completely: with `subset`, pdf-lib loses individual letters in Fira Sans.
  // Without ligatures and kerning, so that the widths match `textWidth`.
  const used = new Set(sheets.flatMap((s) => [...fontsIn(s.shapes)]));
  const embedded = new Map<FontName, PDFFont>();
  for (const name of used) {
    embedded.set(name, await document.embedFont(files[name], {
      features: { liga: false, kern: false },
    }));
  }
  for (const sheet of sheets) {
    const page = document.addPage([sheet.width * POINTS_PER_MM, sheet.height * POINTS_PER_MM]);
    if (sheet.bleed !== undefined) setBoxes(page, sheet.width, sheet.height, sheet.bleed);
    const fonts = {} as Fonts;
    for (const [name, font] of embedded) {
      fonts[name] = { font, key: page.node.newFontDictionary(font.name, font.ref) };
    }
    const out: PDFOperator[] = [
      pushGraphicsState(),
      // From here on millimetres with y downwards, as in the scene.
      concatTransformationMatrix(
        POINTS_PER_MM, 0, 0, -POINTS_PER_MM, 0, sheet.height * POINTS_PER_MM,
      ),
      setLineJoin(LineJoinStyle.Round),
    ];
    for (const shape of sheet.shapes) draw(shape, fonts, paint, out);
    out.push(popGraphicsState());
    // One at a time, because tens of thousands of arguments blow up the call stack.
    for (const operator of out) page.pushOperators(operator);
  }
  return document.save();
}

/** The trim box is the final format; media and bleed box are the whole page. */
function setBoxes(page: PDFPage, width: number, height: number, bleed: number): void {
  const pt = (mm: number) => mm * POINTS_PER_MM;
  page.setBleedBox(0, 0, pt(width), pt(height));
  page.setTrimBox(pt(bleed), pt(bleed), pt(width - 2 * bleed), pt(height - 2 * bleed));
}

function* fontsIn(shapes: readonly Shape[]): Generator<FontName> {
  for (const shape of shapes) {
    if (shape.type === 'text') yield shape.font;
    if (shape.type === 'group') yield* fontsIn(shape.children);
  }
}

const rgb = (hex: string): [number, number, number] =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];

function trace(path: Path, out: PDFOperator[]): void {
  for (const s of path) {
    switch (s[0]) {
      case 'M':
        out.push(moveTo(s[1], s[2]));
        break;
      case 'L':
        out.push(lineTo(s[1], s[2]));
        break;
      case 'C':
        out.push(appendBezierCurve(s[1], s[2], s[3], s[4], s[5], s[6]));
        break;
      case 'Z':
        out.push(closePath());
    }
  }
}

function draw(shape: Shape, fonts: Fonts, paint: Paint, out: PDFOperator[]): void {
  switch (shape.type) {
    case 'path': {
      if (!shape.fill && !shape.stroke) return;
      if (shape.fill) out.push(paint.fill(shape.fill));
      if (shape.stroke) {
        out.push(
          paint.stroke(shape.stroke),
          setLineWidth(shape.width ?? 0.2),
          setLineCap(shape.butt ? LineCapStyle.Butt : LineCapStyle.Round),
          setDashPattern([...(shape.dash ?? [])], 0),
        );
      }
      trace(shape.path, out);
      out.push(shape.fill && shape.stroke ? fillAndStroke() : shape.fill ? fill() : stroke());
      return;
    }
    case 'text':
      drawText(shape, fonts, paint, out);
      return;
    case 'group': {
      const { x = 0, y = 0, scale = 1 } = shape;
      out.push(pushGraphicsState(), concatTransformationMatrix(scale, 0, 0, scale, x, y));
      if (shape.clip) {
        trace(shape.clip, out);
        out.push(clip(), endPath());
      }
      for (const child of shape.children) draw(child, fonts, paint, out);
      out.push(popGraphicsState());
    }
  }
}

function drawText(shape: TextShape, fonts: Fonts, paint: Paint, out: PDFOperator[]): void {
  const { font, key } = fonts[shape.font];
  const { anchor = 'start', halo } = shape;
  const width = anchor === 'start' ? 0 : textWidth(shape.text, shape.size, shape.font);
  const shift = anchor === 'middle' ? width / 2 : width;
  // Text stands upright on the page although y points down; turned text runs upwards.
  const matrix: [number, number, number, number, number, number] = shape.turned
    ? [0, -1, -1, 0, shape.x, shape.y + shift]
    : [1, 0, 0, -1, shape.x - shift, shape.y];
  const text = font.encodeText(shape.text);
  const show = (mode: TextRenderingMode) => {
    out.push(
      beginText(),
      setTextRenderingMode(mode),
      setFontAndSize(key, shape.size),
      setTextMatrix(...matrix),
      showText(text),
      endText(),
    );
  };
  if (halo) {
    out.push(
      paint.stroke(halo.color),
      setLineWidth(halo.width * 2),
      setDashPattern([], 0),
    );
    show(TextRenderingMode.Outline);
  }
  out.push(paint.fill(shape.fill));
  show(TextRenderingMode.Fill);
}
