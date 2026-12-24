import type { Point } from '../core/hex.ts';
import metrics from './font-metrics.json' with { type: 'json' };

/** Alle Maße in Millimetern, y nach unten. `svg.ts` und `pdf.ts` geben Formen nur aus. */
export type Segment =
  | readonly ['M' | 'L', number, number]
  | readonly ['C', number, number, number, number, number, number]
  | readonly ['Z'];
export type Path = readonly Segment[];

export type FontName = 'medium' | 'bold' | 'italic';

export interface PathShape {
  type: 'path';
  path: Path;
  fill?: string;
  stroke?: string;
  width?: number;
  /** Strichlängen; Linienenden sind rund, sofern `butt` fehlt. */
  dash?: readonly number[];
  butt?: boolean;
}

export interface TextShape {
  type: 'text';
  x: number;
  /** Grundlinie. */
  y: number;
  text: string;
  size: number;
  font: FontName;
  fill: string;
  anchor?: 'start' | 'middle' | 'end';
  /** Turned by a quarter: the text reads from bottom to top. */
  turned?: boolean;
  /** Umrandung, damit Schrift auf der Karte lesbar bleibt. */
  halo?: { color: string; width: number };
}

export interface GroupShape {
  type: 'group';
  children: readonly Shape[];
  clip?: Path;
  /** Erst skalieren, dann verschieben; gilt auch für `clip`. */
  scale?: number;
  x?: number;
  y?: number;
}

export type Shape = PathShape | TextShape | GroupShape;

/** Eine fertige Seite oder Zeichenfläche. */
export interface Sheet {
  width: number;
  height: number;
  shapes: readonly Shape[];
  /** Print shop pages only: width of the strip on every side that is cut off. */
  bleed?: number;
}

export const rect = (x: number, y: number, w: number, h: number): Path => [
  ['M', x, y],
  ['L', x + w, y],
  ['L', x + w, y + h],
  ['L', x, y + h],
  ['Z'],
];

export const line = (...points: readonly Point[]): Path =>
  points.map((p, i) => [i ? 'L' : 'M', p.x, p.y] as const);

export const polygon = (points: readonly Point[]): Path => [...line(...points), ['Z']];

const ARC = 0.5522847;

export function circle(x: number, y: number, r: number): Path {
  return roundRect(x - r, y - r, 2 * r, 2 * r, r);
}

export function roundRect(x: number, y: number, w: number, h: number, r: number): Path {
  const k = r * (1 - ARC);
  const [x2, y2] = [x + w, y + h];
  return [
    ['M', x + r, y],
    ['L', x2 - r, y],
    ['C', x2 - k, y, x2, y + k, x2, y + r],
    ['L', x2, y2 - r],
    ['C', x2, y2 - k, x2 - k, y2, x2 - r, y2],
    ['L', x + r, y2],
    ['C', x + k, y2, x, y2 - k, x, y2 - r],
    ['L', x, y + r],
    ['C', x, y + k, x + k, y, x + r, y],
    ['Z'],
  ];
}

/** Textbreite ohne Unterschneidung; Bildschirm und PDF setzen ebenso. */
export function textWidth(text: string, size: number, font: FontName): number {
  const widths = metrics[font];
  let sum = 0;
  for (const char of text) sum += widths[char.codePointAt(0)! - metrics.first] ?? 600;
  return (sum * size) / 1000;
}

/** Halbe Höhe der Großbuchstaben und Ziffern: Abstand Mitte–Grundlinie. */
export const middle = (size: number): number => size * 0.345;
