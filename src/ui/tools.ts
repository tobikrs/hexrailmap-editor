import type { Terrain } from '../core/plan.ts';

export type ToolId =
  | 'select'
  | 'hand'
  | 'brush'
  | 'fill'
  | 'river'
  | 'border'
  | 'town'
  | 'special'
  | 'dot'
  | 'ferry'
  | 'eraser';

export interface Tool {
  id: ToolId;
  /** Kurz genug für die schmale Leiste. */
  name: string;
  /** Ausführlich, für Tooltip und Übersicht der Tastenkürzel. */
  title: string;
  key: string;
  /** Der nächste Schritt für die Statuszeile. */
  hint: string;
  /** Beginnt eine neue Gruppe in der Leiste. */
  divided?: boolean;
}

export const TOOLS: readonly Tool[] = [
  {
    id: 'select',
    name: 'Auswählen',
    title: 'Auswählen und verschieben',
    key: 'V',
    hint: 'Ort oder Fähre anklicken. Orte lassen sich auch ziehen.',
  },
  {
    id: 'hand',
    name: 'Schieben',
    title: 'Karte schieben',
    key: 'H',
    hint: 'Karte ziehen. Geht auch jederzeit mit der Leertaste.',
  },
  {
    id: 'brush',
    name: 'Gelände',
    title: 'Gelände malen',
    key: 'B',
    hint: 'Über Felder ziehen. Gelände mit 1–4 wählen, Breite mit #.',
    divided: true,
  },
  {
    id: 'fill',
    name: 'Füllen',
    title: 'Fläche füllen',
    key: 'F',
    hint: 'Fläche anklicken, um sie ganz umzufärben. Gelände mit 1–4 wählen.',
  },
  {
    id: 'river',
    name: 'Fluss',
    title: 'Fluss zeichnen',
    key: 'R',
    hint: 'An den Kanten entlangziehen oder eine Kante anklicken. Umschalt löscht beim Ziehen.',
  },
  {
    id: 'border',
    name: 'Grenze',
    title: 'Grenze zeichnen',
    key: 'L',
    hint: 'An den Kanten entlangziehen oder eine Kante anklicken. Umschalt löscht beim Ziehen.',
  },
  {
    id: 'town',
    name: 'Ort',
    title: 'Ort setzen',
    key: 'O',
    hint: 'Landfeld anklicken und Namen eintippen.',
    divided: true,
  },
  {
    id: 'special',
    name: 'Sonderziel',
    title: 'Sonderziel setzen',
    key: 'S',
    hint: 'Landfeld anklicken und Namen eintippen. Sonderziele tragen S1–S6.',
  },
  {
    id: 'dot',
    name: 'Stadtpunkt',
    title: 'Stadt als Punkt setzen',
    key: 'P',
    hint: 'Feld anklicken und Namen eintippen. Stadtpunkte spielen nicht mit.',
  },
  {
    id: 'ferry',
    name: 'Fähre',
    title: 'Fähre anlegen',
    key: 'T',
    hint: 'Ersten Hafen anklicken: ein Landfeld am Wasser.',
  },
  {
    id: 'eraser',
    name: 'Radierer',
    title: 'Orte, Flüsse, Grenzen, Fähren und Gelände radieren',
    key: 'E',
    hint: 'Klicken oder ziehen. Orte, Linien und Fähren verschwinden, Gelände wird Flachland.',
    divided: true,
  },
];

export const TERRAIN_KEYS: readonly { terrain: Terrain; key: string }[] = [
  { terrain: 'land', key: '1' },
  { terrain: 'hill', key: '2' },
  { terrain: 'sea', key: '3' },
  { terrain: 'lake', key: '4' },
];
