// Fünf Gegenden, an denen der Generator gemessen wird.
import type { Frame } from '../src/geo/mercator.ts';

export interface Region extends Frame {
  id: string;
  title: string;
}

export const REGIONS: Region[] = [
  { id: 'hamburg', title: 'Hamburg', lat: 53.55, lon: 10.0, metersPerField: 1300, cols: 32, rows: 24 },
  { id: 'nordsee', title: 'Nordseeküste', lat: 53.72, lon: 8.0, metersPerField: 6000, cols: 32, rows: 24 },
  { id: 'saechsische-schweiz', title: 'Sächsische Schweiz', lat: 50.93, lon: 14.15, metersPerField: 1300, cols: 32, rows: 24 },
  { id: 'schweiz', title: 'Schweiz', lat: 46.8, lon: 8.25, metersPerField: 11500, cols: 32, rows: 24 },
  { id: 'israel', title: 'Israel', lat: 31.5, lon: 35.0, metersPerField: 21000, cols: 32, rows: 24 },
];
