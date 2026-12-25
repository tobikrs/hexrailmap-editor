<script lang="ts">
  import type { Format } from '../core/formats.ts';
  import { onMount } from 'svelte';
  import { checkPlan } from '../core/check.ts';
  import AboutDialog from './AboutDialog.svelte';
  import { changeDice, type DiceMode } from '../core/commands.ts';
  import { diceName, type Dice } from '../core/dice.ts';
  import { FILE_EXTENSION, fileName, parsePlan, PlanFileError, serializePlan } from '../core/file.ts';
  import { parseField } from '../core/hex.ts';
  import { describeField, diceOf, placeAt, TERRAIN_NAMES, terrainOf } from '../core/plan.ts';
  import { namesIn, planSecrets } from '../core/redact.ts';
  import { surfaceAt } from '../core/rim.ts';
  import DiceDialog from './DiceDialog.svelte';
  import { Editor } from './editor.svelte.ts';
  import EarlierDialog from './EarlierDialog.svelte';
  import ExampleDialog from './ExampleDialog.svelte';
  import HelpDialog from './HelpDialog.svelte';
  import Lotse from './layouts/Lotse.svelte';
  import MapCanvas from './MapCanvas.svelte';
  import { placeInfo } from './place-info.svelte.ts';
  import MapMode from './MapMode.svelte';
  import NewPlanDialog from './NewPlanDialog.svelte';
  import { nextStep, type Preview } from './preview.ts';
  import PrintDialog from './PrintDialog.svelte';
  import ReportDialog from './ReportDialog.svelte';
  import { detailOf, reporting } from './reporting.svelte.ts';
  import { pickTerrain, type Anchor, type MapOptions, type MapStart, type Shell } from './shell.ts';
  import { Autosave, download } from './storage.ts';
  import { TERRAIN_KEYS, TOOLS } from './tools.ts';

  const editor = new Editor();
  let canvas = $state<ReturnType<typeof MapCanvas>>();
  let fileInput: HTMLInputElement;
  let dialog = $state<'new' | 'earlier' | 'example' | 'map' | 'print' | 'help' | 'dice' | null>(null);
  // No `location` when a test renders on the server.
  /** “Über, Quellen, Datenschutz” (about) lies on top of whatever is open; `?seite=ueber` opens it right away. */
  let about = $state(typeof location !== 'undefined' && new URLSearchParams(location.search).get('seite') === 'ueber');
  /** What map mode starts with when it opens. */
  let mapStart = $state.raw<MapStart>({});
  let hoverField = $state<string | null>(null);
  let preview = $state.raw<Preview | null>(null);
  let zoom = $state(1);
  let anchor = $state.raw<Anchor | null>(null);
  let restored = $state(false);
  let autosave = $state<'saved' | 'pending' | 'failed'>('saved');
  let dropping = $state(false);

  /** Choice of the start instead of the map; only without a saved copy in the browser. */
  let starting = $state(false);
  $effect(() => {
    if (starting && editor.plan !== firstPlan) starting = false;
  });
  const firstPlan = editor.plan;

  const hint = $derived.by(() => {
    if (starting) return 'Wähle einen Anfang. Später geht alles auch über „Datei“ und „Echte Landschaft“.';
    if (preview?.reason) return preview.reason;
    return nextStep(editor, editor.selection?.type ?? null);
  });
  const hoverText = $derived.by(() => {
    if (!hoverField) return '';
    const terrain = terrainOf(editor.plan, hoverField);
    if (!terrain) {
      const { col, row } = parseField(hoverField);
      const surface = surfaceAt(editor.plan, col, row);
      return surface ? `Kartenrand: ${TERRAIN_NAMES[surface]}, nicht im Spiel` : '';
    }
    const name = placeAt(editor.plan, hoverField)?.name;
    return `${describeField(hoverField)}: ${TERRAIN_NAMES[terrain]}${name ? `, ${name}` : ''}`;
  });
  const fileChanged = $derived(editor.filePlan !== editor.plan);

  // Every plan that was ever open may be named in an error text later on.
  $effect(() => reporting.remember(...planSecrets(editor.plan)));

  /** Check only after a pause, so that painting does not compute for every field. */
  const CHECK_DELAY = 250;
  let findings = $state.raw(checkPlan(editor.plan));
  $effect(() => {
    const { plan } = editor;
    const timer = setTimeout(() => (findings = checkPlan(plan)), CHECK_DELAY);
    return () => clearTimeout(timer);
  });
  const verdict = $derived.by(() => {
    const errors = findings.filter((f) => f.severity === 'error').length;
    const warnings = findings.length - errors;
    const parts = [
      errors && `${errors} Fehler`,
      warnings && `${warnings} ${warnings === 1 ? 'Warnung' : 'Warnungen'}`,
    ].filter(Boolean);
    const icon = errors ? ('error' as const) : warnings ? ('warning' as const) : ('ok' as const);
    return { icon, text: parts.join(', ') || 'alles passt' };
  });

  onMount(async () => {
    try {
      const plan = await storage.load();
      if (plan) editor.restore(plan);
      else if (editor.plan === firstPlan) starting = true;
    } catch (error) {
      console.warn('Gesicherter Plan nicht lesbar', error);
      const reason =
        error instanceof PlanFileError
          ? ` ${error.message} Er liegt weiter unter „Datei“ > „Frühere Pläne“.`
          : '';
      editor.notify(`Der im Browser gesicherte Plan ließ sich nicht laden.${reason}`, 'error', technical(error));
    }
    savedPlan = editor.plan;
    restored = true;
  });

  const storage = new Autosave();
  // Not a $state: only `flush` and `leave` read it.
  let savedPlan = editor.plan;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Never two saves at once, otherwise the second would take the first for another window. */
  let writing = Promise.resolve();

  function flush(): Promise<void> {
    clearTimeout(timer);
    return (writing = writing.then(store));
  }

  /** When leaving the page there is no time left for `flush`. */
  function leave(): void {
    if (restored && editor.plan !== savedPlan) storage.writeNow(editor.plan, editor.replaced);
  }

  async function store(): Promise<void> {
    const { plan } = editor;
    if (!restored || plan === savedPlan) return;
    const replaced = [...editor.replaced];
    try {
      const foreign = await storage.write(plan, replaced);
      editor.replaced.splice(0, replaced.length);
      savedPlan = plan;
      if (editor.plan === plan) autosave = 'saved';
      if (foreign) {
        editor.notify(
          'Der Editor ist in zwei Fenstern offen, gesichert wird nur der letzte Stand. Der andere liegt unter „Datei“ > „Frühere Pläne“.',
          'error',
        );
      }
    } catch (error) {
      console.warn('Automatisches Sichern fehlgeschlagen', error);
      if (autosave !== 'failed') {
        editor.notify('Der Browser kann den Plan nicht sichern. Bitte als Datei speichern.', 'error', detailOf(error));
      }
      autosave = 'failed';
    }
  }

  $effect(() => {
    if (!restored || editor.plan === savedPlan) return;
    if (autosave === 'saved') autosave = 'pending';
    clearTimeout(timer);
    timer = setTimeout(() => void flush(), 400);
  });

  function save(): void {
    // Takes over a name field that is still being typed in.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const name = fileName(editor.plan, FILE_EXTENSION);
    download(serializePlan(editor.plan), name, 'application/json');
    editor.filePlan = editor.plan;
    editor.notify(`Gespeichert als „${name}“ im Download-Ordner.`);
  }

  /** Format preselected in “Neuer Plan” (new plan). */
  let newFormat = $state.raw<Format | undefined>(undefined);
  function openNew(format?: Format): void {
    newFormat = format;
    dialog = 'new';
  }

  function openMap(start: MapStart = {}): void {
    // Before that the saved plan is not there yet, and map mode would start from the empty one.
    if (!restored) return;
    // Takes over a name field that is still being typed in.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    editor.dismissMessage();
    mapStart = start;
    dialog = 'map';
  }

  function openPrint(): void {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    dialog = 'print';
  }

  function applyDice(dice: Dice, mode: DiceMode): void {
    if (editor.run(changeDice(dice, mode))) {
      editor.notify(`Jetzt mit ${diceName(dice)}. Zurück mit Strg + Z.`);
    }
  }

  async function open(file: File | undefined): Promise<void> {
    if (!file) return;
    reporting.remember(file.name);
    try {
      const text = await file.text();
      // Before reading it: the error of an unreadable file may quote from it.
      reporting.remember(...namesIn(text));
      const plan = parsePlan(text);
      editor.replace(plan, 'Datei öffnen');
      editor.filePlan = editor.plan;
      editor.notify(`„${file.name}“ geöffnet.`);
    } catch (error) {
      const reason =
        error instanceof PlanFileError ? error.message : 'Die Datei konnte nicht gelesen werden.';
      editor.notify(`„${file.name}“ lässt sich nicht öffnen. ${reason}`, 'error', technical(error));
    }
  }

  /** A `PlanFileError` already says everything in the message itself. */
  const technical = (error: unknown): string => (error instanceof PlanFileError ? error.name : detailOf(error));

  const togglePanel = (panel: 'places' | 'check'): void => {
    editor.panel = editor.panel === panel ? null : panel;
  };

  function onkeydown(event: KeyboardEvent): void {
    if (dialog || about || reporting.request) return;
    const key = event.key.toLowerCase();
    if (event.ctrlKey || event.metaKey) {
      if (event.altKey) return;
      const typing = isTyping(event.target);
      if (key === 's') save();
      else if (key === 'o') fileInput.click();
      else if (key === 'p') openPrint();
      else if (key === 'z' && !typing) event.shiftKey ? editor.redo() : editor.undo();
      else if (key === 'y' && !typing) editor.redo();
      else return;
      event.preventDefault();
      return;
    }
    if (event.altKey || isTyping(event.target) || movesSlider(event)) return;
    if (starting && key !== 'g' && key !== 'k' && key !== '?') return;
    const tool = TOOLS.find((t) => t.key.toLowerCase() === key);
    const terrain = TERRAIN_KEYS.find((t) => t.key === key);
    if (tool) editor.setTool(tool.id);
    else if (terrain) pickTerrain(editor, terrain.terrain);
    else if (key === '#') editor.brushSize = editor.brushSize === 1 ? 3 : 1;
    else if (key === '?') dialog = 'help';
    else if (key === 'g' || key === 'k') openMap();
    else if (key === '0') canvas?.fit();
    else if (key === '+' || key === '=') canvas?.zoomBy(1.25);
    else if (key === '-') canvas?.zoomBy(0.8);
    else if (key === 'arrowleft') canvas?.panBy(-80, 0);
    else if (key === 'arrowright') canvas?.panBy(80, 0);
    else if (key === 'arrowup') canvas?.panBy(0, -80);
    else if (key === 'arrowdown') canvas?.panBy(0, 80);
    else if (key === 'delete' || key === 'backspace') editor.deleteSelection();
    else if (key === 'escape') {
      if (!editor.ferryStart && !editor.selection && !editor.message) editor.panel = null;
      editor.ferryStart = null;
      editor.selection = null;
      editor.dismissMessage();
    } else return;
    event.preventDefault();
  }

  const isTyping = (target: EventTarget | null): boolean =>
    target instanceof Element && target.matches('input:not([type=range]), select, textarea');
  /** The “Echte Karte” (real map) slider needs these keys itself. */
  const movesSlider = (event: KeyboardEvent): boolean =>
    event.key.startsWith('Arrow') && event.target instanceof Element && event.target.matches('[type=range]');

  const shell: Shell = {
    editor,
    get starting() {
      return starting;
    },
    get hint() {
      return hint;
    },
    get hoverText() {
      return hoverText;
    },
    get findings() {
      return findings;
    },
    get saved() {
      const text = { saved: 'Im Browser gesichert', pending: 'Sichert …', failed: 'Nicht gesichert' }[autosave];
      return { text: text + (fileChanged ? ', noch nicht als Datei' : ''), failed: autosave === 'failed' };
    },
    get zoom() {
      return zoom;
    },
    get dropping() {
      return dropping;
    },
    get anchor() {
      return anchor;
    },
    get actions(): Shell['actions'] {
      const { undoLabel, redoLabel, panel } = editor;
      return {
        undo: {
          name: 'Rückgängig',
          title: undoLabel ? `Rückgängig: ${undoLabel} (Strg + Z)` : 'Nichts rückgängig zu machen',
          icon: 'undo',
          disabled: !undoLabel,
          run: () => editor.undo(),
        },
        redo: {
          name: 'Wiederholen',
          title: redoLabel ? `Wiederholen: ${redoLabel} (Strg + Y)` : 'Nichts zu wiederholen',
          icon: 'redo',
          disabled: !redoLabel,
          run: () => editor.redo(),
        },
        places: {
          name: 'Ortsliste',
          title: 'Ortsliste',
          icon: 'list',
          disabled: starting,
          pressed: panel === 'places',
          run: () => togglePanel('places'),
        },
        check: {
          name: 'Prüfung',
          title: `Prüfung: ${verdict.text}`,
          icon: verdict.icon,
          disabled: starting,
          pressed: panel === 'check',
          count: starting ? 0 : findings.length,
          detail: verdict.text,
          testId: 'pruefung',
          run: () => togglePanel('check'),
        },
        save: {
          name: 'Speichern',
          title: 'Als Datei speichern (Strg + S)',
          icon: 'save',
          disabled: starting,
          run: save,
        },
        map: {
          name: editor.plan.geo ? 'Ausschnitt ändern' : 'Echte Landschaft',
          title: editor.plan.geo ? 'Ausschnitt, Größe und Einstellungen ändern (K)' : 'Plan aus echter Landschaft (K)',
          icon: editor.plan.geo ? 'map' : 'generate',
          disabled: false,
          run: () => openMap(),
        },
        print: {
          name: 'Drucken',
          title: 'Drucken und exportieren (Strg + P)',
          icon: 'print',
          disabled: starting,
          run: openPrint,
        },
        help: {
          name: 'Tastenkürzel',
          title: 'Tastenkürzel (?)',
          icon: 'help',
          disabled: false,
          run: () => (dialog = 'help'),
        },
      };
    },
    fileEntries: [
      { label: 'Neuer leerer Plan', run: () => openNew() },
      { label: 'Neuer Plan aus Landschaft', run: () => openMap({ search: true }) },
      { label: 'Datei öffnen', keys: 'Strg + O', run: () => fileInput.click() },
      { label: 'Frühere Pläne', run: () => (dialog = 'earlier') },
      { label: 'Beispiel öffnen', run: () => (dialog = 'example') },
      { label: 'Ortsinfo aus der Wikipedia', checked: placeInfo.enabled, run: () => placeInfo.toggle() },
    ],
    startBlank: () => (starting = false),
    openNew,
    showExamples: () => (dialog = 'example'),
    openMap,
    openFile: () => fileInput.click(),
    openAbout: () => (about = true),
    // No blur here: the focus returns to “Ändern” (change) when the panel closes.
    openDice: () => (dialog = 'dice'),
    zoomBy: (factor) => canvas?.zoomBy(factor),
    fit: () => canvas?.fit(),
  };
</script>

<svelte:window
  {onkeydown}
  onpagehide={leave}
  ondragover={(e) => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    dropping = true;
  }}
  ondragleave={(e) => {
    if (!e.relatedTarget) dropping = false;
  }}
  ondrop={(e) => {
    e.preventDefault();
    dropping = false;
    void open(e.dataTransfer?.files[0]);
  }}
/>
<svelte:document onvisibilitychange={() => void (document.hidden && flush())} />

{#snippet map({ inset, margin, cover }: MapOptions)}
  <MapCanvas
    bind:this={canvas}
    {editor}
    inset={{ top: 0, right: 0, bottom: 0, left: 0, ...inset }}
    {margin}
    {cover}
    bind:hoverField
    bind:preview
    bind:zoom
    bind:anchor
  />
{/snippet}

<Lotse {shell} {map} />

<input
  bind:this={fileInput}
  type="file"
  accept=".json,application/json"
  hidden
  data-testid="datei"
  onchange={(e) => {
    void open(e.currentTarget.files?.[0]);
    e.currentTarget.value = '';
  }}
/>

{#if dialog === 'new'}
  <NewPlanDialog {editor} start={newFormat} onclose={() => (dialog = null)} />
{:else if dialog === 'earlier'}
  <EarlierDialog {editor} onclose={() => (dialog = null)} />
{:else if dialog === 'example'}
  <ExampleDialog {editor} onclose={() => (dialog = null)} />
{:else if dialog === 'map'}
  <MapMode {editor} start={mapStart} onclose={() => (dialog = null)} />
{:else if dialog === 'print'}
  <PrintDialog {editor} onclose={() => (dialog = null)} />
{:else if dialog === 'dice'}
  <DiceDialog
    dice={diceOf(editor.plan)}
    cols={editor.plan.cols}
    rows={editor.plan.rows}
    plan={editor.plan}
    onapply={applyDice}
    onclose={() => (dialog = null)}
  />
{:else if dialog === 'help'}
  <HelpDialog onclose={() => (dialog = null)} onabout={() => (about = true)} />
{/if}

{#if about}
  <AboutDialog onclose={() => (about = false)} />
{/if}

<!-- Last, and rendered here only: it lies on top of whatever it was opened from. -->
{#if reporting.request}
  <ReportDialog request={reporting.request} plan={starting ? null : editor.plan} onclose={() => reporting.close()} />
{/if}
