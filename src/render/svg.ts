import type { Path, Shape, Sheet, TextShape } from './shapes.ts';

const n = (value: number): string => String(Math.round(value * 1000) / 1000);
const escape = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const pathData = (path: Path): string =>
  path.map(([command, ...values]) => command + values.map(n).join(' ')).join('');

const WEIGHT = { medium: '500', bold: '700', italic: '400' } as const;

function textMarkup(shape: TextShape): string {
  const { font, anchor = 'start', halo } = shape;
  const attributes = [
    `x="${n(shape.x)}" y="${n(shape.y)}" font-size="${n(shape.size)}" fill="${shape.fill}"`,
    `font-weight="${WEIGHT[font]}"`,
    font === 'italic' ? 'font-style="italic"' : '',
    anchor === 'start' ? '' : `text-anchor="${anchor}"`,
    shape.turned ? `transform="rotate(-90 ${n(shape.x)} ${n(shape.y)})"` : '',
    halo
      ? `stroke="${halo.color}" stroke-width="${n(halo.width * 2)}" stroke-linejoin="round" paint-order="stroke"`
      : '',
  ];
  return `<text ${attributes.filter(Boolean).join(' ')}>${escape(shape.text)}</text>`;
}

let clipCounter = 0;

function markup(shape: Shape): string {
  switch (shape.type) {
    case 'path': {
      const { fill = 'none', stroke, width = 0.2, dash, butt } = shape;
      const line = stroke
        ? ` stroke="${stroke}" stroke-width="${n(width)}" stroke-linejoin="round"` +
          (butt ? '' : ' stroke-linecap="round"') +
          (dash ? ` stroke-dasharray="${dash.map(n).join(' ')}"` : '')
        : '';
      return `<path d="${pathData(shape.path)}" fill="${fill}"${line}/>`;
    }
    case 'text':
      return textMarkup(shape);
    case 'group': {
      const { x = 0, y = 0, scale = 1, clip } = shape;
      const moved = x || y || scale !== 1;
      const transform = moved ? ` transform="translate(${n(x)} ${n(y)}) scale(${scale})"` : '';
      const inner = shape.children.map(markup).join('');
      if (!clip) return `<g${transform}>${inner}</g>`;
      const id = `clip${++clipCounter}`;
      return `<g${transform}><clipPath id="${id}"><path d="${pathData(clip)}"/></clipPath><g clip-path="url(#${id})">${inner}</g></g>`;
    }
  }
}

/** Inhalt für ein vorhandenes `<svg>`-Element. */
export const shapesToSvg = (shapes: readonly Shape[]): string => shapes.map(markup).join('');

export const FONT_ATTRIBUTES =
  `font-family="'Fira Sans', sans-serif" style="font-kerning:none;font-variant-ligatures:none"`;

/** Eigenständige SVG-Datei in Originalgröße. `css` kann eingebettete Schriften enthalten. */
export function sheetToSvg(sheet: Sheet, css = ''): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n(sheet.width)}mm" height="${n(sheet.height)}mm" ` +
    `viewBox="0 0 ${n(sheet.width)} ${n(sheet.height)}" ${FONT_ATTRIBUTES}>` +
    `${css && `<style>${css}</style>`}${shapesToSvg(sheet.shapes)}</svg>\n`
  );
}
