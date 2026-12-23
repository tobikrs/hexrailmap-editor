/** Echte Karte mit MapLibre. Wird erst geladen, wenn sie gebraucht wird. */
import {
  AttributionControl,
  Map as MapLibre,
  setWorkerUrl,
  type ControlPosition,
  type StyleSpecification,
} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Point } from '../core/hex.ts';
import { ELEVATION_URL, TILEJSON_URL } from '../geo/load.ts';
import { lonLatToWorld, worldToLonLat } from '../geo/mercator.ts';

setWorkerUrl(workerUrl);

/** MapLibre rechnet Zoomstufen mit 512er-Kacheln. */
const WORLD_PX = 512;

const NAME = [
  'coalesce',
  ['get', 'name:de'],
  ['get', 'name:latin'],
  ['get', 'name'],
] as const;

/** Schlichter Stil, der zeigt, was der Generator auswertet: Wasser, Höhen, Grenzen, Orte, Bahnen. */
const STYLE: StyleSpecification = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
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

export interface MapOptions {
  /** Karte mit Maus und Tasten bedienbar. */
  interactive: boolean;
  /** Ecke der Quellenangabe. */
  sources?: ControlPosition;
  onError?: () => void;
}

export function createBasemap(container: HTMLElement, options: MapOptions): MapLibre {
  const map = new MapLibre({
    container,
    style: STYLE,
    interactive: options.interactive,
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    maxPitch: 0,
    fadeDuration: 0,
    attributionControl: false,
    locale: {
      'AttributionControl.ToggleAttribution': 'Quellen anzeigen',
      'Map.Title': 'Echte Karte',
    },
  });
  map.addControl(new AttributionControl({ compact: false }), options.sources ?? 'bottom-right');
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();
  map.on('error', () => options.onError?.());
  return map;
}

/** Kartenausschnitt aus Weltkoordinaten der Mitte und Weltbreite je Bildpunkt. */
export function setMapView(map: MapLibre, center: Point, worldPerPixel: number): void {
  const { lon, lat } = worldToLonLat(center);
  map.jumpTo({ center: [lon, lat], zoom: Math.log2(1 / (WORLD_PX * worldPerPixel)) });
}

/** Mitte und Weltbreite je Bildpunkt der aktuellen Ansicht. */
export function getMapView(map: MapLibre): { center: Point; worldPerPixel: number } {
  const { lng, lat } = map.getCenter();
  return { center: lonLatToWorld(lng, lat), worldPerPixel: 1 / (WORLD_PX * 2 ** map.getZoom()) };
}

export type { MapLibre };
