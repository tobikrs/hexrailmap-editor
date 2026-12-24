import { HEX_MM } from '../core/hex.ts';
import {
  fieldName,
  diceOf,
  numberOwners,
  numbersFor,
  planSize,
  TERRAIN_NAMES,
  type Place,
  type PlaceKind,
  type Plan,
  type Terrain,
} from '../core/plan.ts';
import { isDefaultDice, numberLabel, regionNumbers, townNumbers, type Dice } from '../core/dice.ts';
import { BUILD_COSTS, FERRY_PURCHASE, FERRY_USE } from '../core/rules.ts';
import { borderPen, buildScene, hexagon, placeSymbol, ship, townDot } from './scene.ts';
import { line, rect, textWidth, type FontName, type Shape, type Sheet } from './shapes.ts';
import { COLOR_STYLE, INK_SAVING_STYLE, type MapStyle } from './style.ts';

/** Außenmaß des blauen Rahmens um den Plan. */
export const FRAME_MM = 0.8;
export const CONTROL_LENGTH = 100;
const GAP = 2;
/** Schmaler darf der Streifen nicht werden, sonst passt die Kontrollstrecke nicht hinein. */
const MIN_WIDTH = 110;
/** Ab dieser Breite stehen Titel, Legende und Kontrollstrecke nebeneinander. */
const ONE_ROW_WIDTH = 330;
/** From this width on, the control bar stands beside the title, which saves a strip of height. */
const BAR_BESIDE_WIDTH = 230;
const LEGEND_ROW = 6.6;
const LEGEND_COLUMN = 37.5;

export interface CanvasOptions {
  inkSaving?: boolean;
  /** 1 = Originalgröße. Nur die Karte wird verkleinert, nie der Streifen darunter. */
  scale?: number;
  coordinateSize?: number;
}

/** Karte mit Rahmen und dem Streifen darunter, ohne Papierrand. */
export function buildCanvas(plan: Plan, options: CanvasOptions = {}): Sheet {
  const scale = options.scale ?? 1;
  const style = options.inkSaving ? INK_SAVING_STYLE : COLOR_STYLE;
  const size = canvasSize(plan, scale);
  const map = mapSize(plan, scale);
  const x = (size.width - map.width) / 2 + FRAME_MM * scale;
  return {
    ...size,
    shapes: [
      { type: 'group', x, y: FRAME_MM * scale, scale, children: buildScene(plan, {
        style,
        ...(options.coordinateSize !== undefined && { coordinateSize: options.coordinateSize }),
      }) },
      { type: 'group', y: map.height + GAP, children: strip(plan, size.width, scale, style).shapes },
    ],
  };
}

const mapSize = (plan: Plan, scale: number) => {
  const { width, height } = planSize(plan);
  return { width: (width + 2 * FRAME_MM) * scale, height: (height + 2 * FRAME_MM) * scale };
};

export function canvasSize(plan: Plan, scale: number): { width: number; height: number } {
  const map = mapSize(plan, scale);
  const width = Math.max(MIN_WIDTH, map.width);
  return { width, height: map.height + GAP + strip(plan, width, scale, COLOR_STYLE).height };
}

interface Block {
  height: number;
  shapes: Shape[];
}

function strip(plan: Plan, width: number, scale: number, style: MapStyle): Block {
  const bar = controlBar(scale, style);
  if (width >= ONE_ROW_WIDTH) {
    const titleWidth = 92;
    const legendX = titleWidth + 5;
    const barX = width - CONTROL_LENGTH - 1;
    const title = titleBlock(plan, titleWidth, style);
    let sources = sourceBlock(plan, titleWidth, style);
    // Lange Quellenangaben laufen quer unter dem ganzen Streifen, statt die Titelspalte hoch zu machen.
    const wide = sources.size < 2;
    if (wide) sources = sourceBlock(plan, width, style, 2);
    const legend = legendBlock(plan, barX - legendX - 3, style);
    const above = Math.max(title.height + (wide ? 0 : sources.height), legend.height, bar.height);
    return {
      height: above + (wide ? sources.height : 0),
      shapes: [
        ...title.shapes,
        { type: 'group', y: wide ? above : title.height, children: sources.shapes },
        { type: 'group', x: legendX, children: legend.shapes },
        { type: 'group', x: barX, children: bar.shapes },
      ],
    };
  }
  const beside = width >= BAR_BESIDE_WIDTH;
  const barX = width - CONTROL_LENGTH - 1;
  const headWidth = beside ? barX - 5 : width;
  const title = titleBlock(plan, headWidth, style);
  const sources = sourceBlock(plan, headWidth, style);
  title.shapes.push({ type: 'group', y: title.height, children: sources.shapes });
  title.height += sources.height;
  const legend = legendBlock(plan, width, style);
  if (beside) {
    const head = Math.max(title.height, bar.height);
    return {
      height: head + legend.height,
      shapes: [
        ...title.shapes,
        { type: 'group', x: barX, children: bar.shapes },
        { type: 'group', y: head, children: legend.shapes },
      ],
    };
  }
  return {
    height: title.height + legend.height + 1 + bar.height,
    shapes: [
      ...title.shapes,
      { type: 'group', y: title.height, children: legend.shapes },
      { type: 'group', x: 1, y: title.height + legend.height + 1, children: bar.shapes },
    ],
  };
}

const mm = (value: number): string =>
  value.toLocaleString('de-DE', { maximumFractionDigits: 1 });

function titleBlock(plan: Plan, width: number, style: MapStyle): Block {
  const title = plan.title || 'Dampfross-Spielplan';
  const size = Math.min(7, (7 * (width - 1)) / textWidth(title, 7, 'bold'));
  const shapes: Shape[] = [
    { type: 'text', x: 0, y: 6, text: title, size, font: 'bold', fill: style.ink },
  ];
  const kind = `${plan.title ? 'Dampfross-Spielplan, ' : ''}${plan.cols} × ${plan.rows} Felder`;
  shapes.push({ type: 'text', x: 0, y: 10.2, text: kind, size: 2.8, font: 'medium', fill: style.ink });
  return { height: 11.5, shapes };
}

/** Quellenangaben: lange werden kleiner gesetzt, aber nie weggelassen. */
function sourceBlock(plan: Plan, width: number, style: MapStyle, largest = 2.3): Block & { size: number } {
  if (!plan.sources?.length) return { height: 0, shapes: [], size: largest };
  const text = `Quellen: ${plan.sources.join(', ')}`;
  let size = largest;
  let lines = wrap(text, width, size, 'medium');
  while (lines.length > 3 && size > 1.5) lines = wrap(text, width, (size -= 0.1), 'medium');
  const y = (i: number) => 2.3 + i * size * 1.2;
  return {
    size,
    height: y(lines.length - 1) + 1,
    shapes: lines.map((part, i) => ({
      type: 'text', x: 0, y: y(i), text: part, size, font: 'medium', fill: style.ink,
    })),
  };
}

export function wrap(text: string, width: number, size: number, font: FontName): string[] {
  const lines: string[] = [];
  for (const word of text.split(' ')) {
    const last = lines.at(-1);
    if (last !== undefined && textWidth(`${last} ${word}`, size, font) <= width) {
      lines[lines.length - 1] = `${last} ${word}`;
    } else lines.push(word);
  }
  return lines;
}

interface LegendItem {
  name: string;
  detail: string;
  /** Die Erläuterung nennt nur Kosten; auf dem Beiblatt stehen diese in eigener Tabelle. */
  costOnly?: boolean;
  symbol: Shape[];
}

const CELL = { x: 3.6, y: 3.2 };

function legendItems(plan: Plan, style: MapStyle): LegendItem[] {
  const hex = hexagon(CELL, 3);
  const field = (terrain: Terrain): Shape[] => {
    const water = terrain === 'sea' || terrain === 'lake';
    const outline = water || terrain === 'hill' ? style.outline : style.gridLand;
    const shapes: Shape[] = [
      { type: 'path', path: hex, fill: style[terrain], stroke: outline, width: 0.35 },
    ];
    if (water) {
      const path = [-1.1, 0, 1.1].flatMap((dy) => {
        const y = CELL.y + dy;
        return [
          ['M', CELL.x - 1.8, y],
          ['C', CELL.x - 0.6, y - 0.9, CELL.x + 0.6, y + 0.9, CELL.x + 1.8, y],
        ] as const;
      });
      shapes.push({ type: 'path', path, stroke: style.waves, width: 0.18 });
    }
    return shapes;
  };
  const stripe = (width: number, stroke: string): Shape => ({
    type: 'path',
    path: line({ x: 0.8, y: CELL.y }, { x: 6.4, y: CELL.y }),
    stroke,
    width,
  });
  const scaled = (children: Shape[]): Shape[] => [
    { type: 'group', x: CELL.x, y: CELL.y, scale: 0.5, children },
  ];

  const used = new Set(plan.terrain);
  const costs = BUILD_COSTS;
  const items: LegendItem[] = [
    { name: TERRAIN_NAMES.land, detail: `Bauen ${costs.land}`, costOnly: true, symbol: field('land') },
    {
      name: TERRAIN_NAMES.hill,
      detail: `Bauen ${costs.hill}, Hügel zu Hügel ${costs.hillToHill}`,
      costOnly: true,
      symbol: field('hill'),
    },
    {
      name: 'Fluss',
      detail: `Bauen ${costs.river}, mit Hügel ${costs.hillWithRiver}`,
      costOnly: true,
      symbol: [stripe(1.3, style.river)],
    },
    {
      name: 'Ort',
      detail: `Bauen ${costs.place}`,
      costOnly: true,
      symbol: scaled(placeSymbol({ kind: 'town', numbers: townNumbers(diceOf(plan)).slice(0, 1) }, { x: 0, y: 0 }, style, diceOf(plan))),
    },
  ];
  if (plan.places.some((p) => p.kind === 'special')) {
    items.push({
      name: 'Sonderziel',
      detail: `Bauen ${costs.place}`,
      costOnly: true,
      symbol: scaled(placeSymbol({ kind: 'special', numbers: [1] }, { x: 0, y: 0 }, style)),
    });
  }
  if (plan.places.some((p) => p.kind === 'dot')) {
    items.push({ name: 'Stadt', detail: 'nicht im Spiel', symbol: townDot(CELL, style) });
  }
  for (const terrain of ['sea', 'lake'] as const) {
    if (used.has(terrain)) {
      items.push({ name: TERRAIN_NAMES[terrain], detail: 'nur mit Fähre', symbol: field(terrain) });
    }
  }
  if (plan.borders.size > 0) {
    const { width, color } = borderPen(plan, style);
    items.push({ name: 'Grenze', detail: 'nicht überbaubar', symbol: [stripe(width, color)] });
  }
  if (plan.ferries.some((f) => f.path.length > 0)) {
    items.push({
      name: 'Fähre',
      detail: `Kauf ${FERRY_PURCHASE}, Nutzung ${FERRY_USE}`,
      costOnly: true,
      symbol: [stripe(1.7, style.ferry), stripe(1.05, '#ffffff'), ...ship(CELL, style)],
    });
  }
  return items;
}

function legendBlock(plan: Plan, width: number, style: MapStyle, costs = true): Block {
  const items = legendItems(plan, style);
  const columns = Math.max(1, Math.floor(width / LEGEND_COLUMN));
  const step = width / columns;
  const rows = Math.ceil(items.length / columns);
  const text = (y: number, content: string, size: number, font: FontName): Shape => ({
    type: 'text', x: 8.4, y, text: content, size, font, fill: style.ink,
  });
  return {
    height: rows * LEGEND_ROW,
    shapes: items.map((item, i) => ({
      type: 'group',
      x: Math.floor(i / rows) * step,
      y: (i % rows) * LEGEND_ROW,
      children: [
        ...item.symbol,
        ...(costs || !item.costOnly
          ? [text(2.9, item.name, 2.6, 'bold'), text(5.5, item.detail, 2.1, 'medium')]
          : [text(4.1, item.name, 2.6, 'bold')]),
      ],
    })),
  };
}

/** Strecke zum Nachmessen; ihre Länge hängt nicht von der Verkleinerung ab. */
function controlBar(scale: number, style: MapStyle): Block {
  const top = 7;
  const shapes: Shape[] = [
    {
      type: 'text',
      x: 0,
      y: 4,
      text: `Kontrollstrecke ${CONTROL_LENGTH} mm`,
      size: 2.6,
      font: 'bold',
      fill: style.ink,
    },
    {
      type: 'text',
      x: CONTROL_LENGTH,
      y: 4,
      text: `Feldbreite ${mm(HEX_MM * scale)} mm${scale < 0.9995 ? ' (verkleinert)' : ''}`,
      size: 2.6,
      font: 'medium',
      fill: style.ink,
      anchor: 'end',
    },
  ];
  for (let i = 0; i < 10; i += 2) {
    shapes.push({ type: 'path', path: rect(i * 10, top, 10, 1.6), fill: style.ink });
  }
  const ends = [
    ...line({ x: 0, y: top - 1.2 }, { x: 0, y: top + 2.8 }),
    ...line({ x: CONTROL_LENGTH, y: top - 1.2 }, { x: CONTROL_LENGTH, y: top + 2.8 }),
    ...line({ x: 0, y: top }, { x: CONTROL_LENGTH, y: top }),
    ...line({ x: 0, y: top + 1.6 }, { x: CONTROL_LENGTH, y: top + 1.6 }),
  ];
  shapes.push({ type: 'path', path: ends, stroke: style.ink, width: 0.15, butt: true });
  for (const at of [0, 50, 100]) {
    const anchor = at === 0 ? 'start' : at === 50 ? 'middle' : 'end';
    shapes.push({ type: 'text', x: at, y: 12.4, text: `${at}`, size: 2.3, font: 'medium', fill: style.ink, anchor });
  }
  return { height: 13.5, shapes };
}

const A4 = { width: 210, height: 297 };
const PAGE_MARGIN = 14;
const TEXT_WIDTH = A4.width - 2 * PAGE_MARGIN;
const COLUMN_GAP = 8;
const COLUMN = (TEXT_WIDTH - COLUMN_GAP) / 2;
const ENTRY_ROW = 5.3;
const ENTRY_SIZE = 3.6;

/** Up to this many numbers the whole supplement is one page. */
const ONE_PAGE_NUMBERS = 36;
/** Above that the list of towns has pages of its own, three columns of at most this many rows. */
const LIST_COLUMNS = 3;
const LIST_ROWS = 40;
const LIST_GAP = 6;
/** Extra room between two regions in a column. */
const REGION_GAP = 2.5;

/** Which die counts first. Nothing for two six sided ones: that is what the rules say anyway. */
function diceNote(dice: Dice): string {
  if (isDefaultDice(dice)) return '';
  const [first, second] = dice as readonly [number, number];
  if (dice.length === 3) {
    const twice = new Set(dice).size < 3;
    return [
      `Würfel: ${dice.map((sides) => `W${sides}`).join(', dann ')}.`,
      `Der ${first === second ? 'erste ' : ''}W${first} zählt nur halb: 1 bis ${first / 2} heißt 1, ${first / 2 + 1} bis ${first} heißt 2.`,
      ...(twice ? ['Gleiche Würfel vor dem Wurf unterscheiden, etwa nach der Farbe.'] : []),
      ...(dice.includes(10) ? [first === 10 ? 'Bei den anderen zählt die 10 als 0.' : 'Die 10 zählt als 0.'] : []),
    ].join(' ');
  }
  const note =
    first === second
      ? `Würfel: 2 × W${first}. Vor dem Wurf festlegen, welcher vorn zählt, etwa nach der Farbe.`
      : `Würfel: W${first} und W${second}. Der W${first} zählt vorn.`;
  return dice.includes(10) ? `${note} Die 10 zählt als 0.` : note;
}

/** One A4 page of the supplement, filled from top to bottom. */
function supplementPage(plan: Plan, style: MapStyle, pageName = '') {
  const shapes: Shape[] = [];
  const text = (
    x: number,
    y: number,
    content: string,
    size: number,
    font: FontName = 'medium',
    anchor: 'start' | 'end' = 'start',
  ) => shapes.push({ type: 'text', x, y, text: content, size, font, fill: style.ink, anchor });
  const fitted = (content: string, size: number, font: FontName, width: number) =>
    Math.min(size, (size * width) / textWidth(content, size, font));
  let y = PAGE_MARGIN;
  const heading = (content: string) => {
    y += 9;
    text(PAGE_MARGIN, y, content, 4.4, 'bold');
    y += 2;
    shapes.push({
      type: 'path',
      path: line({ x: PAGE_MARGIN, y }, { x: A4.width - PAGE_MARGIN, y }),
      stroke: style.ink,
      width: 0.3,
    });
    y += 1;
  };

  /** Eine Zeile der Ortsliste: Nummer, Name, Feld. Lange Namen werden kleiner gesetzt. */
  const entry = (x: number, baseline: number, width: number, kind: PlaceKind, number: number, place?: Place) => {
    text(x + 9, baseline, numberLabel(diceOf(plan), kind, number), ENTRY_SIZE, 'bold', 'end');
    if (!place) {
      text(x + 12, baseline, 'nicht vergeben', 3, 'italic');
      return;
    }
    const name = place.name || 'ohne Namen';
    const font = place.name ? 'medium' : 'italic';
    text(x + 12, baseline, name, fitted(name, ENTRY_SIZE, font, width - 22), font);
    text(x + width, baseline, fieldName(place.field), 2.8, 'medium', 'end');
  };

  const title = plan.title || 'Dampfross-Spielplan';
  y += 7;
  text(PAGE_MARGIN, y, title, fitted(title, 7, 'bold', TEXT_WIDTH), 'bold');
  y += 5;
  text(PAGE_MARGIN, y, `Beiblatt zum Spielplan${pageName}`, 3.2);
  const note = diceNote(diceOf(plan));
  if (note) {
    for (const part of wrap(note, TEXT_WIDTH, 3.2, 'bold')) {
      y += 4.4;
      text(PAGE_MARGIN, y, part, 3.2, 'bold');
    }
  }

  /** The towns of some regions in columns side by side; a region is never split. */
  const townList = (regions: readonly (readonly number[])[], columns: number, gap: number) => {
    heading('Orte nach Würfelnummern');
    const towns = numberOwners(plan, 'town');
    const width = (TEXT_WIDTH - (columns - 1) * gap) / columns;
    const perColumn = Math.ceil(regions.length / columns);
    const top = y;
    const groupHeight = regions[0]!.length * ENTRY_ROW + REGION_GAP;
    regions.forEach((region, i) => {
      const x = PAGE_MARGIN + Math.floor(i / perColumn) * (width + gap);
      region.forEach((number, j) => {
        const baseline = top + 4.6 + (i % perColumn) * groupHeight + j * ENTRY_ROW;
        entry(x, baseline, width, 'town', number, towns.get(number));
      });
    });
    y = top + perColumn * groupHeight - 2;
  };

  /** Special goals, building costs, legend and sources. */
  const rest = () => {
    heading('Sonderziele');
    const specials = numberOwners(plan, 'special');
    numbersFor(plan, 'special').forEach((number, i) => {
      const x = PAGE_MARGIN + Math.floor(i / 3) * (COLUMN + COLUMN_GAP);
      entry(x, y + 4.6 + (i % 3) * ENTRY_ROW, COLUMN, 'special', number, specials.get(number));
    });
    y += 3 * ENTRY_ROW;

    heading('Baukosten');
    const costs: [string, number][] = [
      [TERRAIN_NAMES.land, BUILD_COSTS.land],
      ['Ort oder Sonderziel', BUILD_COSTS.place],
      [TERRAIN_NAMES.hill, BUILD_COSTS.hill],
      ['Von Hügel zu Hügel', BUILD_COSTS.hillToHill],
      ['Fluss', BUILD_COSTS.river],
      ['Hügel mit Fluss', BUILD_COSTS.hillWithRiver],
      ['Fähre kaufen', FERRY_PURCHASE],
      ['Fremde Fähre nutzen, je Fahrt', FERRY_USE],
    ];
    costs.forEach(([name, cost], i) => {
      const x = PAGE_MARGIN + Math.floor(i / 4) * (COLUMN + COLUMN_GAP);
      const baseline = y + 4.2 + (i % 4) * 4.8;
      text(x, baseline, name, 3.2);
      text(x + COLUMN, baseline, `${cost}`, 3.2, 'bold', 'end');
    });
    y += 4 * 4.8;

    heading('Legende');
    const legend = legendBlock(plan, TEXT_WIDTH, style, false);
    shapes.push({ type: 'group', x: PAGE_MARGIN, y: y + 1.5, children: legend.shapes });
    y += 1.5 + legend.height;

    if (plan.sources?.length) {
      const sources = sourceBlock(plan, TEXT_WIDTH, style, 2.6);
      shapes.push({ type: 'group', x: PAGE_MARGIN, y: y + 4, children: sources.shapes });
    }
  };

  return { sheet: { ...A4, shapes } as Sheet, townList, rest };
}

/**
 * Beiblatt auf A4 hoch: Orte nach Würfelnummern, Sonderziele, Legende, Baukosten, Quellen. Up to
 * 36 numbers on one page, above that the towns on pages of their own and everything else last.
 */
export function buildSupplements(plan: Plan, options: { inkSaving?: boolean } = {}): Sheet[] {
  const style = options.inkSaving ? INK_SAVING_STYLE : COLOR_STYLE;
  const regions = regionNumbers(diceOf(plan));
  const size = regions[0]!.length;
  if (regions.length * size <= ONE_PAGE_NUMBERS) {
    const page = supplementPage(plan, style);
    page.townList(regions, 2, COLUMN_GAP);
    page.rest();
    return [page.sheet];
  }
  const perPage = LIST_COLUMNS * Math.floor(LIST_ROWS / size);
  const lists = Array.from({ length: Math.ceil(regions.length / perPage) }, (_, i) =>
    regions.slice(i * perPage, (i + 1) * perPage),
  );
  const name = (i: number) => `, Seite ${i + 1} von ${lists.length + 1}`;
  const pages = lists.map((list, i) => {
    const page = supplementPage(plan, style, name(i));
    page.townList(list, LIST_COLUMNS, LIST_GAP);
    return page.sheet;
  });
  const last = supplementPage(plan, style, name(lists.length));
  last.rest();
  return [...pages, last.sheet];
}

/** Zeichenfläche mit weißem Rand, für PNG und SVG. */
export function buildImage(plan: Plan, options: CanvasOptions = {}, margin = 5): Sheet {
  const canvas = buildCanvas(plan, options);
  const [width, height] = [canvas.width + 2 * margin, canvas.height + 2 * margin];
  return {
    width,
    height,
    shapes: [
      { type: 'path', path: rect(0, 0, width, height), fill: '#ffffff' },
      { type: 'group', x: margin, y: margin, children: canvas.shapes },
    ],
  };
}
