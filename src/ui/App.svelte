<script lang="ts">
  import { onMount } from 'svelte';
  import { setTitle } from '../core/commands.ts';
  import { FILE_EXTENSION, fileName, parsePlan, PlanFileError, serializePlan } from '../core/file.ts';
  import { describeField, placeAt, TERRAIN_NAMES, terrainOf } from '../core/plan.ts';
  import { Editor } from './editor.svelte.ts';
  import ExampleDialog from './ExampleDialog.svelte';
  import GenerateDialog from './GenerateDialog.svelte';
  import HelpDialog from './HelpDialog.svelte';
  import Icon from './Icon.svelte';
  import Inspector from './Inspector.svelte';
  import MapCanvas from './MapCanvas.svelte';
  import NewPlanDialog from './NewPlanDialog.svelte';
  import PrintDialog from './PrintDialog.svelte';
  import { download, loadAutosave, writeAutosave } from './storage.ts';
  import Toolbar from './Toolbar.svelte';
  import { TERRAIN_KEYS, TOOLS } from './tools.ts';

  const editor = new Editor();
  let canvas = $state<ReturnType<typeof MapCanvas>>();
  let fileInput: HTMLInputElement;
  let dialog = $state<'new' | 'example' | 'generate' | 'print' | 'help' | null>(null);
  let hoverField = $state<string | null>(null);
  let zoom = $state(1);
  let restored = $state(false);
  let autosave = $state<'saved' | 'pending' | 'failed'>('saved');
  let dropping = $state(false);

  const hint = $derived(TOOLS.find((t) => t.id === editor.tool)?.hint ?? '');
  const hoverText = $derived.by(() => {
    const terrain = hoverField && terrainOf(editor.plan, hoverField);
    if (!hoverField || !terrain) return '';
    const name = placeAt(editor.plan, hoverField)?.name;
    return `${describeField(hoverField)}: ${TERRAIN_NAMES[terrain]}${name ? `, ${name}` : ''}`;
  });
  const fileChanged = $derived(editor.filePlan !== editor.plan);

  onMount(async () => {
    try {
      const plan = await loadAutosave();
      if (plan) editor.restore(plan);
    } catch (error) {
      console.warn('Gesicherter Plan nicht lesbar', error);
      const reason = error instanceof PlanFileError ? ` ${error.message}` : '';
      editor.notify(`Der im Browser gesicherte Plan ließ sich nicht laden.${reason}`, 'error');
    }
    savedPlan = editor.plan;
    restored = true;
  });

  // Kein $state: Nur `flush` liest es.
  let savedPlan = editor.plan;
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function flush(): Promise<void> {
    clearTimeout(timer);
    const { plan } = editor;
    if (!restored || plan === savedPlan) return;
    try {
      await writeAutosave(plan);
      savedPlan = plan;
      if (editor.plan === plan) autosave = 'saved';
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
    if (event.altKey || isTyping(event.target)) return;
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
      editor.ferryStart = null;
      editor.selection = null;
      editor.dismissMessage();
    } else return;
    event.preventDefault();
  }

  const isTyping = (target: EventTarget | null): boolean =>
    target instanceof Element && target.matches('input, select, textarea');
</script>

<svelte:window
  {onkeydown}
  onpagehide={() => void flush()}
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
    <input
      type="text"
      class="title"
      aria-label="Titel des Plans"
      placeholder="Plan ohne Titel"
      maxlength="60"
      autocomplete="off"
      value={editor.plan.title}
      onchange={(e) => editor.run(setTitle(e.currentTarget.value.trim()))}
      onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
    <div class="group">
      <button
        type="button"
        class="icon"
        aria-label="Rückgängig"
        title={editor.undoLabel ? `Rückgängig: ${editor.undoLabel} (Strg + Z)` : 'Nichts rückgängig zu machen'}
        disabled={!editor.undoLabel}
        onclick={() => editor.undo()}><Icon name="undo" /></button
      >
      <button
        type="button"
        class="icon"
        aria-label="Wiederholen"
        title={editor.redoLabel ? `Wiederholen: ${editor.redoLabel} (Strg + Y)` : 'Nichts zu wiederholen'}
        disabled={!editor.redoLabel}
        onclick={() => editor.redo()}><Icon name="redo" /></button
      >
    </div>
    <span class="space"></span>
    <button type="button" onclick={() => (dialog = 'new')}>Neu</button>
    <button type="button" title="Plan aus echter Karte erzeugen (G)" onclick={() => (dialog = 'generate')}>Erzeugen</button>
    <button type="button" onclick={() => fileInput.click()}>Öffnen</button>
    <button type="button" onclick={() => (dialog = 'example')}>Beispiel öffnen</button>
    <button type="button" onclick={save}>Speichern</button>
    <button type="button" class="primary" onclick={openPrint}>Drucken</button>
    <button type="button" onclick={() => (dialog = 'help')}>Tastenkürzel</button>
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

  <div class="left"><Toolbar {editor} /></div>
  <main>
    <MapCanvas bind:this={canvas} {editor} bind:hoverField bind:zoom />
    <div class="zoom" role="group" aria-label="Zoom">
      <button type="button" aria-label="Verkleinern" onclick={() => canvas?.zoomBy(0.8)}>−</button>
      <output title="100 % entspricht der gedruckten Größe">{Math.round(zoom * 100)} %</output>
      <button type="button" aria-label="Vergrößern" onclick={() => canvas?.zoomBy(1.25)}>+</button>
      <button type="button" class="icon" aria-label="Ganzen Plan zeigen" title="Ganzen Plan zeigen (0)" onclick={() => canvas?.fit()}
        ><Icon name="fit" /></button
      >
    </div>
    {#if editor.plan.geo}
      <label class="backdrop">
        Echte Karte
        <input type="range" min="0" max="1" step="0.05" bind:value={editor.mapOpacity} />
      </label>
    {/if}
    {#if editor.message}
      <div class="message {editor.message.kind}" role={editor.message.kind === 'error' ? 'alert' : 'status'}>
        <span>{editor.message.text}</span>
        <button type="button" class="icon" aria-label="Meldung schließen" onclick={() => editor.dismissMessage()}
          ><Icon name="close" /></button
        >
      </div>
    {/if}
    {#if dropping}<div class="drop">Plandatei hier ablegen</div>{/if}
  </main>
  <div class="right"><Inspector {editor} /></div>

  <footer>
    <span class="hint">{hint}</span>
    <span class="field" data-testid="feld">
      {hoverText}
    </span>
    <span data-testid="sicherung">
      {autosave === 'saved' ? 'Im Browser gesichert' : autosave === 'pending' ? 'Sichert …' : 'Nicht gesichert'}{fileChanged
        ? ', noch nicht als Datei'
        : ''}
    </span>
  </footer>
</div>

{#if dialog === 'new'}
  <NewPlanDialog {editor} onclose={() => (dialog = null)} />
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
    grid-template: auto 1fr auto / 12.5rem 1fr 16rem;
    height: 100vh;
  }
  header,
  footer {
    grid-column: 1 / -1;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    background: var(--panel);
  }
  header {
    padding: 0.5rem 0.9rem;
    border-bottom: 1px solid var(--line);
  }
  h1 {
    margin: 0 0.8rem 0 0;
    font-size: 1.05rem;
    white-space: nowrap;
  }
  .title {
    flex: 0 1 20rem;
    min-width: 6rem;
  }
  .group {
    display: flex;
    gap: 0.2rem;
  }
  .space {
    flex: 1;
  }
  .icon {
    display: inline-flex;
    padding: 0.3rem;
    border: 0;
    background: none;
  }
  .left,
  .right {
    display: grid;
    min-height: 0;
    background: var(--panel);
  }
  .left {
    border-right: 1px solid var(--line);
  }
  .right {
    border-left: 1px solid var(--line);
  }
  main {
    position: relative;
    min-width: 0;
    min-height: 0;
  }
  .zoom {
    position: absolute;
    right: 0.8rem;
    bottom: 0.8rem;
    display: flex;
    align-items: center;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--panel);
  }
  .zoom button {
    min-width: 2rem;
    justify-content: center;
    border: 0;
    background: none;
  }
  .zoom output {
    min-width: 3.2rem;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
  .backdrop {
    position: absolute;
    bottom: 0.8rem;
    left: 0.8rem;
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.35rem 0.7rem;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--panel);
  }
  .backdrop input {
    width: 8rem;
    padding: 0;
    border: 0;
    accent-color: var(--accent);
  }
  .message {
    position: absolute;
    top: 0.8rem;
    left: 50%;
    display: flex;
    align-items: center;
    gap: 0.6rem;
    max-width: min(34rem, calc(100% - 2rem));
    padding: 0.45rem 0.5rem 0.45rem 0.9rem;
    border-radius: 6px;
    background: var(--ink);
    color: #fff;
    line-height: 1.4;
    transform: translateX(-50%);
  }
  .message.error {
    background: var(--error);
  }
  .message .icon {
    color: inherit;
  }
  .drop {
    position: absolute;
    inset: 1rem;
    display: grid;
    place-items: center;
    border: 3px dashed var(--accent);
    border-radius: 8px;
    background: rgb(251 250 245 / 0.8);
    font-size: 1.3rem;
    pointer-events: none;
  }
  footer {
    gap: 1.5rem;
    padding: 0.3rem 0.9rem;
    border-top: 1px solid var(--line);
    font-size: 0.85rem;
    color: var(--muted);
    white-space: nowrap;
  }
  .hint {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--ink);
  }
</style>
