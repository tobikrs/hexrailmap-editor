/** Shared by the print tests: fonts, a plan with every legend entry, pages as images. */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { addFerry, addPlace, setRivers } from '../../src/core/commands.ts';
import { edgeBetween, fieldVertices } from '../../src/core/hex.ts';
import { createPlan, type Plan, type Terrain } from '../../src/core/plan.ts';
import type { FontFiles } from '../../src/render/pdf.ts';

const font = (path: string) =>
  readFileSync(new URL(`../../node_modules/@expo-google-fonts/fira-sans/${path}.ttf`, import.meta.url));
export const fonts: FontFiles = {
  medium: font('500Medium/FiraSans_500Medium'),
  bold: font('700Bold/FiraSans_700Bold'),
  italic: font('400Regular_Italic/FiraSans_400Regular_Italic'),
};

/** A plan with every legend entry and long source lines. */
export function busy(cols: number, rows: number): Plan {
  const terrain = createPlan(cols, rows).terrain.slice() as Terrain[];
  terrain[cols + 2] = 'sea';
  terrain[cols + 3] = 'sea';
  terrain[2 * cols + 6] = 'lake';
  terrain[2 * cols + 8] = 'hill';
  const [a, b] = fieldVertices(8, 8);
  const placed = [
    addPlace('1,1', 'town', 'Emden'),
    addPlace('4,1', 'town', 'Celle'),
    addPlace('6,4', 'special', 'Kiel'),
    addPlace('9,4', 'dot', 'Norden'),
    addFerry('1,1', '4,1'),
    setRivers([edgeBetween(a!, b!)], true),
  ].reduce((plan, command) => command.apply(plan), { ...createPlan(cols, rows), terrain } as Plan);
  return {
    ...placed,
    borders: new Set(placed.rivers),
    title: 'Ein außerordentlich langer Titel für einen Spielplan an der Nordsee',
    sources: [
      '© OpenStreetMap-Mitwirkende (ODbL)',
      'OpenFreeMap, OpenMapTiles',
      'Höhen: Terrain Tiles auf AWS (Mapzen, USGS, NASA, EU-DEM Copernicus)',
      'Ländergrenzen: Natural Earth, faktischer Stand',
    ],
  };
}

export interface Raster {
  width: number;
  height: number;
  data: Uint8Array;
}
export function raster(file: string, page: number, density: number): Raster {
  const out = execFileSync(
    'pdftoppm',
    ['-gray', '-r', String(density * 25.4), '-f', String(page), '-l', String(page), file],
    { maxBuffer: 1 << 28 },
  );
  const head = /^P5\s+(\d+)\s+(\d+)\s+255\s/.exec(out.subarray(0, 40).toString('latin1'))!;
  return { width: Number(head[1]), height: Number(head[2]), data: out.subarray(head[0].length) };
}
