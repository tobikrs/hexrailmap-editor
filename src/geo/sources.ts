/**
 * Source credits for user interface and printout. The texts are required by https://openfreemap.org (section
 * “Attribution”) and https://github.com/tilezen/joerd/blob/master/docs/attribution.md.
 */
import { frameCorners, type Frame } from './mercator.ts';

export const MAP_SOURCE = 'OpenFreeMap © OpenMapTiles Data from OpenStreetMap';
export const BORDER_SOURCE = 'Ländergrenzen: Natural Earth';
export const SEARCH_SOURCE = 'Suche: Photon, Daten © OpenStreetMap-Mitwirkende';

const WORLDWIDE = [
  'ETOPO1: U.S. National Oceanic and Atmospheric Administration',
  '3DEP, GMTED2010 und SRTM: U.S. Geological Survey',
];

/** [text, west, south, east, north]: credit if the excerpt touches the area. */
const REGIONAL: readonly (readonly [string, number, number, number, number])[] = [
  ['ArcticDEM: DigitalGlobe, Inc., NSF awards 1043681, 1559691, 1542736', -180, 60, 180, 90],
  ['© Commonwealth of Australia (Geoscience Australia) 2017', 112, -44, 154, -10],
  ['© offene Daten Österreichs – Digitales Geländemodell (DGM) Österreich', 9.5, 46.3, 17.2, 49.1],
  ['contains information licensed under the Open Government Licence – Canada', -141, 41, -52, 84],
  ['EU-DEM: Copernicus data and information funded by the European Union', -32, 27, 45, 72],
  ['INEGI, Continental relief, 2016', -118.5, 14.5, -86.5, 32.8],
  ['© 2011 Crown copyright (c) Land Information New Zealand and the New Zealand Government', 166, -48, 179, -34],
  ['© Kartverket', 4, 57.5, 32, 81],
  ['© Environment Agency copyright and/or database right 2015', -6.5, 49.8, 2, 55.9],
];

/** Every credit of the elevation data, for the “Über” (about) page; `elevationSource` picks by excerpt. */
export const ELEVATION_CREDITS: readonly string[] = [
  ...REGIONAL.map(([text]) => text),
  ...WORLDWIDE,
];

export function elevationSource(frame: Frame): string {
  const { west, south, east, north } = frameCorners(frame);
  const regional = REGIONAL.filter(
    ([, w, s, e, n]) => west <= e && east >= w && south <= n && north >= s,
  ).map(([text]) => text);
  return `Höhen: Mapzen/Tilezen Terrain Tiles; ${[
    ...regional,
    ...WORLDWIDE,
  ].join('; ')}`;
}

export function planSources(frame: Frame, used: { elevation: boolean; borders: boolean }): string[] {
  return [
    MAP_SOURCE,
    ...(used.elevation ? [elevationSource(frame)] : []),
    ...(used.borders ? [BORDER_SOURCE] : []),
  ];
}
