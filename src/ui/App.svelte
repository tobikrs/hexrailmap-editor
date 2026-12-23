<script lang="ts">
  import { onMount } from 'svelte';
  import { checkPlan } from '../core/check.ts';
  import { setTitle } from '../core/commands.ts';
  import { FILE_EXTENSION, fileName, parsePlan, PlanFileError, serializePlan } from '../core/file.ts';
  import { parseField } from '../core/hex.ts';
  import { describeField, placeAt, TERRAIN_NAMES, terrainOf } from '../core/plan.ts';
  import { surfaceAt } from '../core/rim.ts';
  import { Editor } from './editor.svelte.ts';
  import EarlierDialog from './EarlierDialog.svelte';
  import ExampleDialog from './ExampleDialog.svelte';
  import FileMenu from './FileMenu.svelte';
  import GenerateDialog from './GenerateDialog.svelte';
  import HelpDialog from './HelpDialog.svelte';
  import Icon from './Icon.svelte';
  import Inspector from './Inspector.svelte';
  import MapCanvas from './MapCanvas.svelte';
  import NewPlanDialog from './NewPlanDialog.svelte';
  import { nextStep, type Preview } from './preview.ts';
  import PrintDialog from './PrintDialog.svelte';
  import StartView from './StartView.svelte';
  import { Autosave, download } from './storage.ts';
  import Toolbar from './Toolbar.svelte';
  import { TERRAIN_KEYS, TOOLS } from './tools.ts';

  const editor = new Editor();
  let canvas = $state<ReturnType<typeof MapCanvas>>();
  let fileInput: HTMLInputElement;
  let dialog = $state<'new' | 'earlier' | 'example' | 'generate' | 'print' | 'help' | null>(null);
  let hoverField = $state<string | null>(null);
  let preview = $state.raw<Preview | null>(null);
  let zoom = $state(1);
  let restored = $state(false);
  let autosave = $state<'saved' | 'pending' | 'failed'>('saved');
  let dropping = $state(false);
  let windowWidth = $state(0);

  /** Auswahl des Anfangs statt der Karte; nur ohne Sicherung im Browser. */
  let starting = $state(false);
  $effect(() => {
    if (starting && editor.plan !== firstPlan) starting = false;
  });
  const firstPlan = editor.plan;

  /** Eigenschaftenbereich samt Abstand; auf schmalen Fenstern darf er den Plan verdecken. */
  const inset = $derived(windowWidth >= 1100 ? 272 : 0);

  const hint = $derived.by(() => {
    if (starting) return 'Wähle einen Anfang. Später geht alles auch über „Datei“ und „Generieren“.';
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

  /** Erst nach einer Pause prüfen, damit das Malen nicht bei jedem Feld rechnet. */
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
      editor.notify(`Der im Browser gesicherte Plan ließ sich nicht laden.${reason}`, 'error');
    }
    savedPlan = editor.plan;
    restored = true;
  });

  const storage = new Autosave();
  // Kein $state: Nur `flush` und `leave` lesen es.
  let savedPlan = editor.plan;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Nie zwei Sicherungen zugleich, sonst hielte die zweite die erste für ein anderes Fenster. */
  let writing = Promise.resolve();

  function flush(): Promise<void> {
    clearTimeout(timer);
    return (writing = writing.then(store));
  }

  /** Beim Verlassen der Seite bleibt keine Zeit mehr für `flush`. */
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
        editor.notify('Der Browser kann den Plan nicht sichern. Bitte als Datei speichern.', 'error');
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
    // Übernimmt ein Namensfeld, in dem noch getippt wird.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const name = fileName(editor.plan, FILE_EXTENSION);
    download(serializePlan(editor.plan), name, 'application/json');
    editor.filePlan = editor.plan;
    editor.notify(`Gespeichert als „${name}“ im Download-Ordner.`);
  }

  function openPrint(): void {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    dialog = 'print';
  }

  async function open(file: File | undefined): Promise<void> {
    if (!file) return;
    try {
      const plan = parsePlan(await file.text());
      editor.replace(plan, 'Datei öffnen');
      editor.filePlan = editor.plan;
      editor.notify(`„${file.name}“ geöffnet.`);
    } catch (error) {
      const reason =
        error instanceof PlanFileError ? error.message : 'Die Datei konnte nicht gelesen werden.';
      editor.notify(`„${file.name}“ lässt sich nicht öffnen. ${reason}`, 'error');
    }
  }

  const togglePanel = (panel: 'places' | 'check'): void => {
    editor.panel = editor.panel === panel ? null : panel;
  };

  function onkeydown(event: KeyboardEvent): void {
    if (dialog) return;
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
    if (starting && key !== 'g' && key !== '?') return;
    const tool = TOOLS.find((t) => t.key.toLowerCase() === key);
    const terrain = TERRAIN_KEYS.find((t) => t.key === key);
    if (tool) editor.setTool(tool.id);
    else if (terrain) {
      editor.terrain = terrain.terrain;
      if (editor.tool !== 'fill') editor.setTool('brush');
    } else if (key === '#') editor.brushSize = editor.brushSize === 1 ? 3 : 1;
    else if (key === '?') dialog = 'help';
    else if (key === 'g') dialog = 'generate';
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
  /** Diese Tasten braucht der Regler „Echte Karte“ selbst. */
  const movesSlider = (event: KeyboardEvent): boolean =>
    event.key.startsWith('Arrow') && event.target instanceof Element && event.target.matches('[type=range]');
</script>

<svelte:window
  bind:innerWidth={windowWidth}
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

<div class="app">
  <header>
    <h1>Dampfross Map-Editor</h1>
    <FileMenu
      entries={[
        { label: 'Neuer Plan', run: () => (dialog = 'new') },
        { label: 'Datei öffnen', keys: 'Strg + O', run: () => fileInput.click() },
        { label: 'Frühere Pläne', run: () => (dialog = 'earlier') },
        { label: 'Beispiel öffnen', run: () => (dialog = 'example') },
      ]}
    />
    <input
      type="text"
      class="title"
      aria-label="Titel des Plans"
      title="Titel des Plans, steht auch auf dem Ausdruck"
      placeholder="Plan ohne Titel"
      maxlength="60"
      autocomplete="off"
      disabled={starting}
      value={editor.plan.title}
      onchange={(e) => editor.run(setTitle(e.currentTarget.value.trim()))}
      onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
    <div class="group">
      <button
        type="button"
        class="quiet icon"
        aria-label="Rückgängig"
        title={editor.undoLabel ? `Rückgängig: ${editor.undoLabel} (Strg + Z)` : 'Nichts rückgängig zu machen'}
        disabled={!editor.undoLabel}
        onclick={() => editor.undo()}><Icon name="undo" /></button
      >
      <button
        type="button"
        class="quiet icon"
        aria-label="Wiederholen"
        title={editor.redoLabel ? `Wiederholen: ${editor.redoLabel} (Strg + Y)` : 'Nichts zu wiederholen'}
        disabled={!editor.redoLabel}
        onclick={() => editor.redo()}><Icon name="redo" /></button
      >
    </div>
    <span class="space"></span>
    <div class="group">
      <button
        type="button"
        class="quiet"
        aria-pressed={editor.panel === 'places'}
        disabled={starting}
        onclick={() => togglePanel('places')}><Icon name="list" /> Ortsliste</button
      >
      <button
        type="button"
        class="quiet check {verdict.icon}"
        aria-pressed={editor.panel === 'check'}
        title="Prüfung: {verdict.text}"
        disabled={starting}
        data-testid="pruefung"
        onclick={() => togglePanel('check')}
      >
        <Icon name={verdict.icon} /> Prüfung
        {#if findings.length && !starting}<span class="tabular" aria-hidden="true">{findings.length}</span>{/if}
        <span class="unseen">{verdict.text}</span>
      </button>
    </div>
    <div class="group">
      <button type="button" title="Als Datei speichern (Strg + S)" disabled={starting} onclick={save}
        ><Icon name="save" /> Speichern</button
      >
      <button
        type="button"
        title="Plan aus echter Landschaft generieren (G)"
        onclick={() => (dialog = 'generate')}><Icon name="generate" /> Generieren</button
      >
      <button
        type="button"
        class="primary"
        title="Drucken und exportieren (Strg + P)"
        disabled={starting}
        onclick={openPrint}><Icon name="print" /> Drucken</button
      >
      <button
        type="button"
        class="quiet icon"
        aria-label="Tastenkürzel"
        title="Tastenkürzel (?)"
        onclick={() => (dialog = 'help')}><Icon name="help" /></button
      >
    </div>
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
  </header>

  <div class="left"><Toolbar {editor} disabled={starting} /></div>
  <main>
    <MapCanvas bind:this={canvas} {editor} {inset} bind:hoverField bind:preview bind:zoom />
    <Inspector {editor} {findings} />
    {#if starting}
      <StartView
        onblank={() => (starting = false)}
        ongenerate={() => (dialog = 'generate')}
        onexample={() => (dialog = 'example')}
        onopen={() => fileInput.click()}
      />
    {/if}
    {#if editor.message}
      <div class="message {editor.message.kind}" role={editor.message.kind === 'error' ? 'alert' : 'status'}>
        {#if editor.message.kind === 'error'}<Icon name="error" />{/if}
        <span>{editor.message.text}</span>
        <button
          type="button"
          class="quiet icon"
          aria-label="Meldung schließen"
          title="Meldung schließen (Escape)"
          onclick={() => editor.dismissMessage()}><Icon name="close" /></button
        >
      </div>
    {/if}
    {#if dropping}<div class="drop">Plandatei hier ablegen</div>{/if}
  </main>

  <footer>
    <span class="hint" data-testid="schritt">{hint}</span>
    {#if !starting}
      <span class="field tabular" data-testid="feld">{hoverText}</span>
      <span class={{ failed: autosave === 'failed' }} data-testid="sicherung">
        {autosave === 'saved' ? 'Im Browser gesichert' : autosave === 'pending' ? 'Sichert …' : 'Nicht gesichert'}{fileChanged
          ? ', noch nicht als Datei'
          : ''}
      </span>
      {#if editor.plan.geo}
        <label title="Lässt die echte Karte durch den Plan scheinen">
          Echte Karte
          <input type="range" min="0" max="1" step="0.05" bind:value={editor.mapOpacity} />
        </label>
      {/if}
      <div class="zoom" role="group" aria-label="Zoom">
        <button type="button" class="quiet icon" aria-label="Verkleinern" title="Verkleinern (−)" onclick={() => canvas?.zoomBy(0.8)}
          ><Icon name="minus" /></button
        >
        <output class="tabular" title="100 % entspricht der gedruckten Größe">{Math.round(zoom * 100)} %</output>
        <button type="button" class="quiet icon" aria-label="Vergrößern" title="Vergrößern (+)" onclick={() => canvas?.zoomBy(1.25)}
          ><Icon name="plus" /></button
        >
        <button type="button" class="quiet icon" aria-label="Ganzen Plan zeigen" title="Ganzen Plan zeigen (0)" onclick={() => canvas?.fit()}
          ><Icon name="fit" /></button
        >
      </div>
    {/if}
  </footer>
</div>

{#if dialog === 'new'}
  <NewPlanDialog {editor} onclose={() => (dialog = null)} />
{:else if dialog === 'earlier'}
  <EarlierDialog {editor} onclose={() => (dialog = null)} />
{:else if dialog === 'example'}
  <ExampleDialog {editor} onclose={() => (dialog = null)} />
{:else if dialog === 'generate'}
  <GenerateDialog {editor} onclose={() => (dialog = null)} />
{:else if dialog === 'print'}
  <PrintDialog {editor} onclose={() => (dialog = null)} />
{:else if dialog === 'help'}
  <HelpDialog onclose={() => (dialog = null)} />
{/if}

<style>
  .app {
    display: grid;
    grid-template: auto minmax(0, 1fr) auto / var(--tools-width) minmax(0, 1fr);
    height: 100vh;
  }
  header,
  footer {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    background: var(--bar);
  }
  header {
    gap: var(--s1) var(--s3);
    min-height: var(--bar-height);
    padding: var(--s1) var(--s3) var(--s1) var(--s4);
    border-bottom: 1px solid var(--line);
  }
  h1 {
    font-size: var(--text-m);
    font-weight: 700;
    white-space: nowrap;
  }
  /* Sieht wie eine Überschrift aus und wird erst beim Zeigen zum Feld. */
  header .title {
    flex: 100 1 8rem;
    max-width: 17rem;
    border-color: transparent;
    background: none;
    text-overflow: ellipsis;
  }
  header .title:hover:not(:disabled) {
    border-color: var(--line);
    background: var(--paper);
  }
  header .title:focus {
    border-color: var(--line-strong);
    background: var(--paper);
  }
  .group {
    display: flex;
    gap: var(--s1);
  }
  .space {
    flex: 1;
  }
  .quiet[aria-pressed='true'],
  .quiet[aria-pressed='true']:hover:not(:disabled) {
    border-color: var(--line);
    background: var(--pressed);
  }
  .check.error:not(:disabled) :global(svg) {
    color: var(--error);
  }
  .check.warning:not(:disabled) :global(svg) {
    color: var(--warning);
  }
  .left {
    display: grid;
    min-height: 0;
    border-right: 1px solid var(--line);
    background: var(--bar);
  }
  main {
    position: relative;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }
  .message {
    position: absolute;
    bottom: var(--s4);
    left: 50%;
    display: flex;
    align-items: center;
    gap: var(--s2);
    width: max-content;
    max-width: min(36rem, calc(100% - 2 * var(--s4)));
    padding: var(--s1) var(--s1) var(--s1) var(--s3);
    border: 1px solid var(--ink);
    border-radius: var(--radius);
    background: var(--ink);
    color: var(--paper);
    transform: translateX(-50%);
  }
  .message button:hover {
    color: var(--ink);
  }
  .message :focus-visible {
    outline-color: currentColor;
    outline-offset: -2px;
  }
  .message.error {
    border-color: var(--error);
    background: var(--paper);
    color: var(--ink);
  }
  .message.error > :global(svg) {
    color: var(--error);
  }
  .drop {
    position: absolute;
    inset: var(--s4);
    display: grid;
    place-items: center;
    border: 2px dashed var(--line-strong);
    border-radius: var(--radius);
    background: var(--veil);
    font-size: var(--text-l);
    pointer-events: none;
  }
  footer {
    gap: 0 var(--s5);
    min-height: 2.25rem;
    padding: 0 var(--s2) 0 var(--s4);
    border-top: 1px solid var(--line);
    font-size: var(--text-s);
    color: var(--muted);
  }
  footer > * {
    white-space: nowrap;
  }
  .hint {
    flex: 1 1 24rem;
    min-width: 0;
    overflow: hidden;
    font-size: var(--text-m);
    text-overflow: ellipsis;
    color: var(--ink);
  }
  .failed {
    color: var(--error);
  }
  footer label {
    display: flex;
    align-items: center;
    gap: var(--s2);
  }
  footer label input {
    width: 7rem;
  }
  .zoom {
    display: flex;
    align-items: center;
  }
  .zoom output {
    min-width: 2.75rem;
    text-align: center;
  }
  @media (max-width: 1180px) {
    h1 {
      position: absolute;
      width: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
  }
</style>
