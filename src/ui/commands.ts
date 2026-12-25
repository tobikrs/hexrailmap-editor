import { FORMATS, formatName } from '../core/formats.ts';
import { placeLabel } from '../core/dice.ts';
import { describeField, diceOf, PLACE_NAMES, TERRAIN_NAMES } from '../core/plan.ts';
import type { IconName } from './Icon.svelte';
import { BRUSH_SIZES, pickBrushSize, pickTerrain, type Shell } from './shell.ts';
import { TERRAIN_KEYS, TOOLS } from './tools.ts';

/** A keyword that the input line understands. */
export interface Command {
  id: string;
  label: string;
  /** Further words under which it is found. */
  words?: string;
  /** Small addition on the right, such as the keyboard shortcut. */
  note?: string;
  icon: IconName;
  group: 'Als Nächstes' | 'Werkzeuge' | 'Gelände' | 'Plan' | 'Ansicht' | 'Orte auf dem Plan' | 'Echte Karte';
  run: () => void;
}

const plain = (text: string): string =>
  text
    .toLowerCase()
    .replaceAll('ß', 'ss')
    .normalize('NFD')
    .replaceAll(/\p{Mark}/gu, '');

/** Everything that can be triggered with a keyword. */
export function allCommands(shell: Shell): Command[] {
  const { editor, actions, fileEntries } = shell;
  const list: Command[] = [];
  if (!shell.starting) {
    for (const tool of TOOLS) {
      list.push({
        id: `werkzeug-${tool.id}`,
        label: tool.name,
        words: tool.title,
        note: tool.key,
        icon: tool.id,
        group: 'Werkzeuge',
        run: () => editor.setTool(tool.id),
      });
    }
    for (const { terrain, key } of TERRAIN_KEYS) {
      list.push({
        id: `gelaende-${terrain}`,
        label: `${TERRAIN_NAMES[terrain]} malen`,
        note: key,
        icon: 'brush',
        group: 'Gelände',
        run: () => pickTerrain(editor, terrain),
      });
    }
    for (const { size, name } of BRUSH_SIZES) {
      list.push({
        id: `pinsel-${size}`,
        label: `Pinsel ${name.toLowerCase()}`,
        words: 'Breite Größe',
        note: '#',
        icon: 'brush',
        group: 'Gelände',
        run: () => pickBrushSize(editor, size),
      });
    }
  }
  const words: Partial<Record<keyof typeof actions, string>> = {
    print: 'PDF PNG SVG exportieren Export',
    save: 'Datei sichern herunterladen',
    map: 'Landschaft Ausschnitt Karte Generieren Rahmen Heimatland Regler Ort suchen',
    help: 'Hilfe Kürzel Tasten',
    check: 'Fehler Warnung spielbar',
    places: 'Orte Nummern Städte',
  };
  for (const id of ['map', 'places', 'check', 'save', 'print', 'undo', 'redo', 'help'] as const) {
    const action = actions[id];
    if (action.disabled) continue;
    list.push({
      id: `aktion-${id}`,
      label: action.name,
      ...(words[id] && { words: words[id] }),
      ...(action.count && { note: String(action.count) }),
      icon: action.icon,
      group: 'Plan',
      run: action.run,
    });
  }
  for (const { label, checked, run } of fileEntries) {
    const note = checked === undefined ? {} : { note: checked ? 'an' : 'aus' };
    list.push({ id: `datei-${label}`, label, words: 'Datei', ...note, icon: 'file', group: 'Plan', run });
  }
  for (const format of FORMATS) {
    list.push({
      id: `format-${formatName(format)}`,
      label: `Neuer Plan ${formatName(format)}`,
      words: 'Format Größe Datei leer',
      note: `${format.cols} × ${format.rows}`,
      icon: 'file',
      group: 'Plan',
      run: () => shell.openNew(format),
    });
  }
  if (shell.starting) return list;
  list.push(
    { id: 'zoom-in', label: 'Vergrößern', words: 'Zoom', note: '+', icon: 'plus', group: 'Ansicht', run: () => shell.zoomBy(1.25) },
    { id: 'zoom-out', label: 'Verkleinern', words: 'Zoom', note: '−', icon: 'minus', group: 'Ansicht', run: () => shell.zoomBy(0.8) },
    { id: 'zoom-fit', label: 'Ganzen Plan zeigen', words: 'Zoom einpassen', note: '0', icon: 'fit', group: 'Ansicht', run: () => shell.fit() },
  );
  for (const place of editor.plan.places) {
    list.push({
      id: `ort-${place.id}`,
      label: place.name || `${PLACE_NAMES[place.kind]} ohne Namen (${describeField(place.field)})`,
      words: `${PLACE_NAMES[place.kind]} ${placeLabel(diceOf(shell.editor.plan), place)}`,
      note: placeLabel(diceOf(shell.editor.plan), place),
      icon: place.kind,
      group: 'Orte auf dem Plan',
      run: () => editor.jumpTo({ type: 'place', id: place.id, field: place.field }),
    });
  }
  return list;
}

/** Matching keywords, best first; last always the search on the real map. */
export function findCommands(shell: Shell, query: string): Command[] {
  const wanted = plain(query.trim());
  const list = allCommands(shell);
  if (!wanted) {
    const next = shell.starting ? [] : suggest(shell);
    return [
      ...next.map((idea, i): Command => ({ ...idea, id: `naechstes-${i}`, group: 'Als Nächstes' })),
      // Places and single formats only show up when searched for.
      ...list.filter((c) => c.group !== 'Orte auf dem Plan' && !c.id.startsWith('format-')),
    ];
  }
  const terms = wanted.split(/\s+/);
  const rank = (command: Command): number => {
    const label = plain(command.label);
    if (label === wanted) return 0;
    if (label.startsWith(wanted)) return 1;
    const text = ` ${label} ${plain(command.words ?? '')} ${plain(command.group)}`;
    if (terms.every((t) => text.includes(` ${t}`))) return 2;
    return terms.every((t) => t.length > 2 && text.includes(t)) ? 3 : 9;
  };
  return [
    ...list
      .map((command) => ({ command, at: rank(command) }))
      .filter(({ at }) => at < 9)
      .sort((a, b) => a.at - b.at)
      .slice(0, 12)
      .map(({ command }) => command),
    {
      id: 'suche',
      label: `„${query.trim()}“ auf der echten Karte suchen`,
      icon: 'search',
      group: 'Echte Karte',
      run: () => shell.openMap({ place: query.trim() }),
    },
  ];
}

export interface Suggestion {
  label: string;
  icon: IconName;
  run: () => void;
}

/** What suggests itself next in the state of this plan, at most three. */
export function suggest(shell: Shell): Suggestion[] {
  const { editor, actions, findings } = shell;
  const { plan } = editor;
  const list: Suggestion[] = [];
  const towns = plan.places.filter((p) => p.kind === 'town');
  const drawn = plan.terrain.some((t) => t !== 'land') || plan.rivers.size + plan.borders.size > 0;
  if (!drawn && towns.length === 0) {
    list.push(
      { label: 'Meer malen', icon: 'brush', run: () => pickTerrain(editor, 'sea') },
      { label: 'Aus echter Landschaft', icon: 'generate', run: actions.map.run },
    );
  }
  if (towns.length > 0 && findings.length > 0 && editor.panel !== 'check') {
    list.push({
      label: findings.length === 1 ? '1 Hinweis ansehen' : `${findings.length} Hinweise ansehen`,
      icon: actions.check.icon,
      run: actions.check.run,
    });
  }
  if (towns.length < 6 && editor.tool !== 'town') {
    list.push({ label: 'Ort setzen', icon: 'town', run: () => editor.setTool('town') });
  }
  if (plan.geo) {
    list.push(
      editor.mapOpacity > 0
        ? { label: 'Nur den Plan zeigen', icon: 'close', run: () => (editor.mapOpacity = 0) }
        : { label: 'Echte Karte durchscheinen lassen', icon: 'generate', run: () => (editor.mapOpacity = 0.5) },
    );
  }
  if (towns.length > 0 && editor.panel !== 'places') {
    list.push({ label: 'Ortsliste zeigen', icon: 'list', run: actions.places.run });
  }
  if (towns.length > 0 && findings.length === 0) {
    list.push({ label: 'Plan drucken', icon: 'print', run: actions.print.run });
  }
  return list.slice(0, 3);
}
