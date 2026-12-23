import type { Terrain } from '../core/plan.ts';

export type ToolId =
  | 'select'
  | 'hand'
  | 'brush'
  | 'fill'
  | 'river'
  | 'town'
  | 'special'
  | 'ferry'
  | 'eraser';

export interface Tool {
  id: ToolId;
  name: string;
  key: string;
  hint: string;
}

export const TOOLS: readonly Tool[] = [
  { id: 'select', name: 'Auswählen', key: 'V', hint: 'Ort oder Fähre anklicken. Ort ziehen, um ihn zu verschieben.' },
  { id: 'hand', name: 'Karte schieben', key: 'H', hint: 'Karte ziehen. Geht auch jederzeit mit Leertaste oder mittlerer Maustaste.' },
  { id: 'brush', name: 'Gelände malen', key: 'B', hint: 'Über Felder ziehen. Tasten 1–5 wählen das Gelände, # wechselt die Breite.' },
  { id: 'fill', name: 'Fläche füllen', key: 'F', hint: 'Zusammenhängende Fläche anklicken, um sie ganz umzufärben.' },
  { id: 'river', name: 'Fluss', key: 'R', hint: 'Entlang der Kanten ziehen. Klick auf eine Kante setzt oder löscht sie, Umschalt löscht beim Ziehen.' },
  { id: 'town', name: 'Ort', key: 'O', hint: 'Landfeld anklicken, Namen eintippen, Eingabetaste.' },
  { id: 'special', name: 'Sonderziel', key: 'S', hint: 'Landfeld anklicken. Sonderziele tragen die Nummern S1–S6.' },
  { id: 'ferry', name: 'Fähre', key: 'T', hint: 'Zwei Küstenfelder nacheinander anklicken. Escape bricht ab.' },
  { id: 'eraser', name: 'Radierer', key: 'E', hint: 'Löscht Orte, Flüsse und Fähren. Gelände ändert der Pinsel.' },
];

export const TERRAIN_KEYS: readonly { terrain: Terrain; key: string }[] = [
  { terrain: 'land', key: '1' },
  { terrain: 'hill', key: '2' },
  { terrain: 'sea', key: '3' },
  { terrain: 'lake', key: '4' },
  { terrain: 'abroad', key: '5' },
];
