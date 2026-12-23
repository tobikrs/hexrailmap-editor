/** Formen aus `render/` auf eine Zeichenfläche, für den Kartenmodus. Maßstab und Lage setzt der Aufrufer. */
import type { Path, Shape, TextShape } from '../render/shapes.ts';

export type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const FONTS: Record<TextShape['font'], string> = { medium: '500', bold: '700', italic: 'italic 400' };

export function tracePath(target: Context | Path2D, path: Path): void {
  for (const segment of path) {
    if (segment[0] === 'M') target.moveTo(segment[1], segment[2]);
    else if (segment[0] === 'L') target.lineTo(segment[1], segment[2]);
    else if (segment[0] === 'C') target.bezierCurveTo(segment[1], segment[2], segment[3], segment[4], segment[5], segment[6]);
    else target.closePath();
  }
}

/** Zeichnet wie `svg.ts`: gleiche Strichenden, gleiche Schrift. */
export function paintShapes(context: Context, shapes: readonly Shape[]): void {
  for (const shape of shapes) {
    if (shape.type === 'group') {
      const { x = 0, y = 0, scale = 1, clip, children } = shape;
      context.save();
      context.translate(x, y);
      context.scale(scale, scale);
      if (clip) {
        context.beginPath();
        tracePath(context, clip);
        context.clip();
      }
      paintShapes(context, children);
      context.restore();
    } else if (shape.type === 'text') {
      context.font = `${FONTS[shape.font]} ${shape.size}px "Fira Sans"`;
      context.fontKerning = 'none';
      context.textAlign = shape.anchor === 'middle' ? 'center' : shape.anchor === 'end' ? 'right' : 'left';
      if (shape.halo) {
        context.strokeStyle = shape.halo.color;
        context.lineWidth = shape.halo.width * 2;
        context.lineJoin = 'round';
        context.strokeText(shape.text, shape.x, shape.y);
      }
      context.fillStyle = shape.fill;
      context.fillText(shape.text, shape.x, shape.y);
    } else {
      context.beginPath();
      tracePath(context, shape.path);
      if (shape.fill && shape.fill !== 'none') {
        context.fillStyle = shape.fill;
        context.fill();
      }
      if (shape.stroke) {
        context.strokeStyle = shape.stroke;
        context.lineWidth = shape.width ?? 0.2;
        context.lineJoin = 'round';
        context.lineCap = shape.butt ? 'butt' : 'round';
        context.setLineDash(shape.dash ? [...shape.dash] : []);
        context.stroke();
      }
    }
  }
}
