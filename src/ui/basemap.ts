/** Real map behind the plan, with MapLibre. Only loaded when it is needed. */
import {
  AttributionControl,
  Map as MapLibre,
  setWorkerUrl,
  type StyleSpecification,
} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Point } from '../core/hex.ts';
import { worldToLonLat } from '../geo/mercator.ts';
import { ELEVATION_DOWN, ELEVATION_URL, GLYPHS_URL, MAP_DOWN, TILEJSON_URL } from '../geo/services.ts';

setWorkerUrl(workerUrl);

/** MapLibre computes zoom levels with 512 tiles. */
const WORLD_PX = 512;

const NAME = [
  'coalesce',
  ['get', 'name:de'],
  ['get', 'name:latin'],
  ['get', 'name'],
] as const;

/**
 * Plain style that shows what the generator evaluates: water, heights, borders, places, ferries. Roads and
 * railways only help with orientation.
 */
const STYLE: StyleSpecification = {
  version: 8,
  glyphs: GLYPHS_URL,
  sources: {
    karte: { type: 'vector', url: TILEJSON_URL },
    hoehen: {
      type: 'raster-dem',
      tiles: [ELEVATION_URL],
      encoding: 'terrarium',
      tileSize: 256,
      maxzoom: 13,
      attribution: 'Höhen: Mapzen/Tilezen Terrain Tiles',
    },
  },
  layers: [
    { id: 'grund', type: 'background', paint: { 'background-color': '#f4f1e6' } },
    {
      id: 'wald',
      type: 'fill',
      source: 'karte',
      'source-layer': 'landcover',
      filter: ['==', ['get', 'class'], 'wood'],
      paint: { 'fill-color': '#cfdcb6', 'fill-opacity': 0.6 },
    },
    {
      id: 'relief',
      type: 'hillshade',
      source: 'hoehen',
      paint: { 'hillshade-exaggeration': 0.55, 'hillshade-shadow-color': '#6b4a2b' },
    },
    {
      id: 'wasser',
      type: 'fill',
      source: 'karte',
      'source-layer': 'water',
      filter: ['!=', ['get', 'brunnel'], 'tunnel'],
      paint: { 'fill-color': '#8fc1dd' },
    },
    {
      id: 'fluss',
      type: 'line',
      source: 'karte',
      'source-layer': 'waterway',
      filter: ['!=', ['get', 'brunnel'], 'tunnel'],
      paint: {
        'line-color': '#4d95c0',
        'line-width': ['match', ['get', 'class'], 'river', 2, 1],
      },
    },
    {
      id: 'strasse',
      type: 'line',
      source: 'karte',
      'source-layer': 'transportation',
      filter: ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], true, false],
      paint: { 'line-color': '#c9b98f', 'line-width': 1 },
    },
    {
      id: 'bahn',
      type: 'line',
      source: 'karte',
      'source-layer': 'transportation',
      filter: ['==', ['get', 'class'], 'rail'],
      paint: { 'line-color': '#8a8073', 'line-width': 1 },
    },
    {
      id: 'faehre',
      type: 'line',
      source: 'karte',
      'source-layer': 'transportation',
      filter: ['==', ['get', 'class'], 'ferry'],
      paint: { 'line-color': '#1f5f94', 'line-width': 1.2, 'line-dasharray': [4, 3] },
    },
    {
      id: 'grenze',
      type: 'line',
      source: 'karte',
      'source-layer': 'boundary',
      filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
      paint: { 'line-color': '#b3261e', 'line-width': 1.4 },
    },
    {
      id: 'orte',
      type: 'symbol',
      source: 'karte',
      'source-layer': 'place',
      filter: [
        'match',
        ['get', 'class'],
        ['city', 'town', 'village', 'suburb', 'quarter', 'island'],
        true,
        false,
      ],
      layout: {
        'text-field': NAME as never,
        'text-font': ['Noto Sans Regular'],
        'text-size': ['match', ['get', 'class'], 'city', 14, 'town', 12, 11],
        'symbol-sort-key': ['coalesce', ['get', 'rank'], 30],
      },
      paint: { 'text-color': '#23201b', 'text-halo-color': '#fff', 'text-halo-width': 1.4 },
    },
  ],
};

/** The map accepts no input itself, it follows the view of the editor. */
export function createBasemap(container: HTMLElement, onError: (problem: string) => void): MapLibre {
  const map = new MapLibre({
    container,
    style: STYLE,
    interactive: false,
    fadeDuration: 0,
    attributionControl: false,
    locale: { 'Map.Title': 'Echte Karte' },
  });
  map.addControl(new AttributionControl({ compact: false }), 'bottom-left');
  // A failed source or tile carries the name of its source.
  map.on('error', (event) => onError((event as { sourceId?: string }).sourceId === 'hoehen' ? ELEVATION_DOWN : MAP_DOWN));
  return map;
}

/** Map view from world coordinates of the centre and world width per pixel. */
export function setMapView(map: MapLibre, center: Point, worldPerPixel: number): void {
  const { lon, lat } = worldToLonLat(center);
  map.jumpTo({ center: [lon, lat], zoom: Math.log2(1 / (WORLD_PX * worldPerPixel)) });
}

export type { MapLibre };
