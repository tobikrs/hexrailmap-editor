/**
 * The colours of the print shop PDF, for coated paper. This is the only place that says which CMYK
 * value belongs to a screen colour. A colour without an entry is an error, never converted silently.
 */
import type { Plan } from '../core/plan.ts';
import type { Cmyk } from './pdf.ts';
import { borderPen, borderShare } from './scene.ts';
import { COLOR_STYLE, INK_SAVING_STYLE } from './style.ts';

const WHITE: Cmyk = [0, 0, 0, 0];
/** Text and grey lines are pure black, so that nothing shifts between the plates. */
const black = (k: number): Cmyk => [0, 0, 0, k];

const TABLE: Readonly<Record<string, Cmyk>> = {
  '#ffffff': WHITE, // land, halo, white
  '#cf7a2e': [15, 60, 95, 0], // hill
  '#2a1c10': black(95), // hachure
  '#4ba3e0': [68, 24, 0, 0], // sea; waves when saving ink
  '#86c5ec': [46, 8, 0, 0], // lake
  '#123f6b': [100, 65, 0, 40], // waves
  '#1f9be8': [80, 25, 0, 0], // river
  '#1b6fb8': [90, 50, 0, 0], // frame
  '#d8232a': [0, 100, 90, 5], // border, town, broken ferry
  '#14274a': [100, 80, 0, 55], // ferry
  '#1a1a1a': black(100), // outline
  '#111111': black(100), // ink
  '#7b7b78': black(62), // limit
  '#8f8f8c': black(54), // rim outline
  '#92928e': black(54), // coordinates
  '#a3a3a0': black(44), // grid on land
  '#96571f': [0, 55, 85, 45], // grid on hills
  '#256ca6': [90, 50, 0, 15], // grid on water
  '#ececea': black(9), // rim: land
  '#ddbb9b': [8, 27, 40, 4], // rim: hill
  '#a6cbe3': [36, 10, 2, 3], // rim: sea
  '#c0dae9': [24, 6, 2, 3], // rim: lake
  '#e59a9c': [0, 50, 30, 4], // rim: border
  '#93c8ea': [42, 9, 0, 0], // rim: river
  // Only when saving ink.
  '#fbeee0': [0, 7, 13, 0], // hill
  '#f4f4f2': black(5), // rim: land
  '#f3e6d8': [0, 7, 13, 4], // rim: hill
  '#dfecf4': [12, 3, 0, 3], // rim: sea and lake
  '#bdbdba': black(32), // grid on land
  '#d5b08c': [0, 25, 40, 16], // grid on hills
  '#a9d2ef': [34, 9, 0, 0], // grid on water
};

const entry = (hex: string): Cmyk => {
  const value = TABLE[hex.toLowerCase()];
  if (!value) throw new Error(`Farbe ${hex} hat keinen CMYK-Wert.`);
  return value;
};

const mixed = (color: Cmyk, paper: Cmyk, share: number): Cmyk =>
  color.map((part, i) => Math.round((part * share + paper[i]! * (1 - share)) * 100) / 100) as unknown as Cmyk;

/**
 * The CMYK value of every colour a plan is drawn with. The border fades with the scale of the map
 * (`borderPen`); its two mixed colours are mixed here from the CMYK values in the same proportion.
 */
export function cmykColors(plan: Pick<Plan, 'geo'>, { inkSaving = false } = {}): (hex: string) => Cmyk {
  const style = inkSaving ? INK_SAVING_STYLE : COLOR_STYLE;
  const pen = borderPen(plan, style);
  const share = borderShare(plan.geo);
  const borders = new Map<string, Cmyk>([
    [pen.color, mixed(entry(style.border), entry(style.land), share)],
    [pen.rim, mixed(entry(style.rimBorder), entry(style.rim.land), share)],
  ]);
  return (hex) => borders.get(hex) ?? entry(hex);
}
