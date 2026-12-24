<script lang="ts">
  import '@fontsource-variable/geist/wght.css';
  import '@fontsource-variable/fraunces/opsz.css';
  import { APP_NAME, APP_SUBTITLE } from '../../core/app-name.ts';
  import { TERRAIN_NAMES } from '../../core/plan.ts';
  import { findCommands, type Command } from '../commands.ts';
  import FileMenu from '../FileMenu.svelte';
  import Icon from '../Icon.svelte';
  import Inspector from '../Inspector.svelte';
  import Act from '../parts/Act.svelte';
  import Blend from '../parts/Blend.svelte';
  import Notice from '../parts/Notice.svelte';
  import Saved from '../parts/Saved.svelte';
  import Swatch from '../parts/Swatch.svelte';
  import TitleField from '../parts/TitleField.svelte';
  import Zoom from '../parts/Zoom.svelte';
  import {
    BRUSH_SIZES,
    sizeProps,
    TERRAIN_TOOLS,
    terrainProps,
    toolProps,
    type LayoutProps,
  } from '../shell.ts';
  import { SKETCH, startChoices } from '../start-choices.ts';
  import { TERRAIN_KEYS, TOOLS } from '../tools.ts';

  let { shell, map }: LayoutProps = $props();
  const { editor, actions } = $derived(shell);

  let width = $state(0);
  let leftRail = $state(0);
  let rightRail = $state(0);
  /** Distance of the bars to the edge and to the map. */
  const GAP = 8;
  const inset = $derived(
    shell.starting ? {} : { top: 50, left: GAP + leftRail, right: GAP + rightRail },
  );

  const painting = $derived(TERRAIN_TOOLS.includes(editor.tool));

  // Properties stand on the right, for places at the right edge on the left: the selection stays visible.
  let panelWidth = $state(0);
  const cover = $derived(2 * GAP + rightRail + panelWidth);
  const aside = $derived.by(() => {
    const { anchor } = shell;
    return !editor.panel && anchor && anchor.x + anchor.reach + GAP > width - cover ? 'left' : 'right';
  });

  // Input line: type a keyword, pick a suggestion, Enter.
  let query = $state('');
  let listening = $state(false);
  let active = $state(0);
  let input = $state<HTMLInputElement>();
  let list = $state<HTMLElement>();
  const found = $derived(listening ? findCommands(shell, query) : []);
  const current = $derived(found[active]);
  const groups = $derived.by(() => {
    const all = new Map<string, { command: Command; at: number }[]>();
    found.forEach((command, at) => {
      const group = all.get(command.group) ?? [];
      group.push({ command, at });
      all.set(command.group, group);
    });
    return [...all];
  });

  function run(command: Command | undefined): void {
    if (!command) return;
    query = '';
    listening = false;
    input?.blur();
    command.run();
  }

  function onkeydown(event: KeyboardEvent): void {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && listening && found.length) {
      active = (active + step + found.length) % found.length;
      queueMicrotask(() => list?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }));
    } else if (event.key === 'Enter') run(current);
    else if (event.key === 'Escape') {
      query = '';
      listening = false;
      input?.blur();
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }

  /** `/` and Ctrl + K jump into the input line from anywhere. */
  function onshortcut(event: KeyboardEvent): void {
    const slash = event.key === '/' && !(event.target as Element).matches?.('input, select, textarea');
    if (!slash && !(event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey))) return;
    if (document.querySelector('dialog[open]')) return;
    event.preventDefault();
    input?.focus();
  }

  const start = {
    blank: () => shell.startBlank(),
    map: () => shell.openMap(),
    example: () => shell.showExamples(),
  };
</script>

<svelte:window bind:innerWidth={width} onkeydown={onshortcut} />

{#snippet composer(placeholder: string)}
  <div class={{ composer: true, listening }}>
    <Icon name="search" />
    <input
      bind:this={input}
      bind:value={query}
      type="text"
      role="combobox"
      aria-label="Stichwort eingeben"
      aria-expanded={listening}
      aria-controls="lotse-treffer"
      aria-autocomplete="list"
      aria-activedescendant={current && `treffer-${current.id}`}
      autocomplete="off"
      spellcheck="false"
      {placeholder}
      onfocus={() => {
        listening = true;
        active = 0;
      }}
      onblur={() => {
        listening = false;
        // The next step then stands in the field again.
        if (!shell.starting) query = '';
      }}
      oninput={() => {
        listening = true;
        active = 0;
      }}
      {onkeydown}
    />
    {#if !shell.starting && !listening}{@render step()}{/if}
    <button
      type="button"
      class="send"
      aria-label="Ausführen"
      title="Ausführen (Eingabetaste)"
      disabled={!query.trim()}
      onpointerdown={(e) => e.preventDefault()}
      onclick={() => run(current)}><Icon name="send" /></button
    >
    {#if listening}
      <div class="found" id="lotse-treffer" role="listbox" aria-label="Treffer" bind:this={list}>
        {#each groups as [group, entries] (group)}
          <div role="group" aria-label={group}>
            <p aria-hidden="true">{group}</p>
            {#each entries as { command, at } (command.id)}
              <!-- The keyboard stays in the input field, arrows and Enter run there. -->
              <div
                id="treffer-{command.id}"
                class="hit"
                role="option"
                tabindex="-1"
                aria-selected={command === current}
                onpointermove={() => (active = at)}
                onpointerdown={(e) => {
                  e.preventDefault();
                  run(command);
                }}
              >
                <Icon name={command.icon} /><span>{command.label}</span>
                {#if command.note}<kbd>{command.note}</kbd>{/if}
              </div>
            {/each}
          </div>
        {/each}
      </div>
    {/if}
  </div>
{/snippet}

{#snippet step()}
  <!-- Lies over the empty input field; a click hits the field below. -->
  <div class="step">
    <!-- Faded in word by word; the whole sentence is read out. -->
    {#key shell.hint}
      <p class="voice" data-testid="schritt" title={shell.hint}>
        {#each shell.hint.split(' ') as word, i (i)}<span style:--i={i}>{word}</span>{' '}{/each}
      </p>
    {/key}
    <small><span class="tabular" data-testid="feld">{shell.hoverText}</span><Saved {shell} /></small>
  </div>
  <span class="find" aria-hidden="true"><b>Suchen</b><kbd>/</kbd></span>
{/snippet}

<div class={{ lotse: true, starting: shell.starting }}>
  <main>{@render map({ inset, margin: GAP, cover: editor.panel ? cover : 0 })}</main>

  <h1 class="unseen">{APP_NAME}</h1>
  {#if shell.starting}
    <section class="start" aria-labelledby="start">
      <div class="switch files"><FileMenu entries={shell.fileEntries} /></div>
      <div class="switch"><Act action={actions.help} class="quiet icon" /></div>
      <p class="name"><b>{APP_NAME}</b> <span class="note">{APP_SUBTITLE}</span></p>
      <h2 id="start">Welche Landschaft wird dein Spielplan?</h2>
      {@render composer('Ort eingeben, z. B. Hamburg oder Schweiz')}
      <div class="choices">
        {#each startChoices() as { id, title, text, drawing } (id)}
          <button type="button" class="quiet" onclick={start[id]}>
            <svg viewBox="-1 -1 {SKETCH.width + 2} {SKETCH.height + 2}" aria-hidden="true">{@html drawing}</svg>
            <b>{title}</b>
            <span class="note">{text}</span>
          </button>
        {/each}
      </div>
      <p class="note">
        <span data-testid="schritt">Du kannst auch eine Plandatei hierher ziehen.</span>
        <button type="button" onclick={() => shell.openFile()}>Datei öffnen</button>
        <button type="button" class="quiet" onclick={() => shell.openAbout()}>Über, Quellen, Datenschutz</button>
      </p>
    </section>
  {:else}
    <header>
      <div class="card file">
        <FileMenu entries={shell.fileEntries} />
        <TitleField {shell} />
        <Act action={actions.undo} class="quiet icon" />
        <Act action={actions.redo} class="quiet icon" />
      </div>
      {@render composer('Meer, Berlin, drucken …')}
      <div class="card more">
        <Act action={actions.help} class="quiet icon" />
      </div>
    </header>

    <div class="rail left" bind:clientWidth={leftRail}>
      <nav class="card" aria-label="Werkzeuge">
        {#each TOOLS as tool (tool.id)}
          {#if tool.divided}<hr />{/if}
          <button class="tile" {...toolProps(shell, tool)}><Icon name={tool.id} /><span class="name">{tool.name}</span></button>
        {/each}
      </nav>
      {#if painting}
        <div class="card terrain">
          <div role="group" aria-label="Gelände">
            {#each TERRAIN_KEYS as entry (entry.terrain)}
              <button {...terrainProps(shell, entry)}><Swatch terrain={entry.terrain} /><span class="name">{TERRAIN_NAMES[entry.terrain]}</span></button>
            {/each}
          </div>
          {#if editor.tool === 'brush'}
            <div class="sizes" role="group" aria-label="Pinselbreite">
              {#each BRUSH_SIZES as entry (entry.size)}<button {...sizeProps(shell, entry)}>{entry.name}</button>{/each}
            </div>
          {/if}
        </div>
      {/if}
    </div>

    <div class="rail right" bind:clientWidth={rightRail}>
      <div class="card" role="group" aria-label="Plan">
        <Act action={actions.map} class="tile" />
        <Act action={actions.places} class="tile" />
        <Act action={actions.check} class="tile {actions.check.icon}" />
        <Act action={actions.save} class="tile" />
        <Act action={actions.print} class="tile primary" />
      </div>
      <div class="card view"><Blend {shell} /><Zoom {shell} /></div>
    </div>

    <div class="props {aside}" style:--rail="{aside === 'left' ? leftRail : rightRail}px" bind:clientWidth={panelWidth}>
      <Inspector {editor} findings={shell.findings} ondice={() => shell.openDice()} />
    </div>
  {/if}
  <Notice {shell} />
</div>

<style>
  .lotse {
    position: relative;
    height: 100vh;
    overflow: hidden;
    background: radial-gradient(#cfcfd8 1px, transparent 1.4px) 0 0 / 18px 18px var(--desk);
  }
  main {
    position: absolute;
    inset: 0;
  }
  .starting main {
    visibility: hidden;
  }
  .card {
    border-radius: var(--radius-panel);
    background: #fff;
    box-shadow:
      0 0 0 1px rgb(22 22 26 / 0.06),
      0 8px 24px -10px rgb(22 22 26 / 0.28);
  }

  /* At the top: file, the next step with the search, help. One flat line. */
  header {
    position: absolute;
    z-index: 3;
    top: 8px;
    right: 8px;
    left: 8px;
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 52rem) minmax(0, 1fr);
    align-items: center;
    gap: var(--s3);
    height: 42px;
    pointer-events: none;
  }
  header > * {
    pointer-events: auto;
  }
  header .card {
    display: flex;
    align-items: center;
    justify-self: start;
    min-width: 0;
    height: 42px;
    padding: 0 3px;
    border-radius: 99px;
  }
  header .card :global(button) {
    border-radius: 99px;
  }
  header .more {
    justify-self: end;
  }
  .file :global(.title) {
    flex: 0 1 12rem;
    width: 12rem;
    min-width: 4rem;
    font-family: var(--font-voice);
    font-size: 1.125rem;
    line-height: 1;
  }
  :is(.file, .files) :global([role='menu']) {
    top: calc(100% + 10px);
    padding: 6px;
    border: 0;
    border-radius: 16px;
    box-shadow:
      0 0 0 1px var(--line),
      0 24px 60px -12px rgb(22 22 26 / 0.4);
  }
  :is(.file, .files) :global([role='menuitem']) {
    border-radius: 10px;
  }

  /* Vertical bars at the sides: the map leaves room there anyway. */
  .rail {
    position: absolute;
    z-index: 1;
    top: 58px;
    bottom: 8px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    pointer-events: none;
  }
  .rail > * {
    flex: none;
    pointer-events: auto;
  }
  .left {
    left: 8px;
    width: 76px;
  }
  .right {
    right: 8px;
    width: 76px;
  }
  .rail .card {
    display: grid;
    gap: 1px;
    padding: 4px;
  }
  .rail :global(.tile) {
    position: relative;
    flex-direction: column;
    gap: 1px;
    width: 100%;
    min-height: 2.75rem;
    padding: 0;
    border-color: transparent;
    border-radius: 14px;
    background: none;
    font-size: 0.6875rem;
    font-weight: 500;
    line-height: 1.2;
    letter-spacing: -0.02em;
    /* “Ausschnitt ändern” (change excerpt) needs two lines. */
    text-align: center;
    white-space: normal;
  }
  .rail :global(.tile:hover:not(:disabled)) {
    background: var(--hover);
  }
  nav .tile[aria-pressed='true'],
  nav .tile[aria-pressed='true']:hover:not(:disabled),
  .right :global(.tile.primary) {
    background: var(--ink);
    color: #fff;
  }
  .right :global(.tile.primary:hover:not(:disabled)) {
    background: var(--accent-dark);
  }
  .right :global(.tile[aria-pressed='true']) {
    background: var(--pressed);
  }
  .right :global(.tile.error svg) {
    color: var(--error);
  }
  .right :global(.tile.warning svg) {
    color: var(--warning);
  }
  .right :global(.count) {
    position: absolute;
    top: 2px;
    left: calc(50% + 6px);
    min-width: 1.125rem;
    border-radius: 1rem;
    background: var(--ink);
    line-height: 1.125rem;
    text-align: center;
    color: #fff;
  }
  hr {
    width: 1.75rem;
    height: 1px;
    margin: 3px auto;
    border: 0;
    background: var(--line);
  }

  .terrain > [role='group'] {
    display: grid;
    gap: 1px;
  }
  .terrain button {
    --swatch: 0.875rem;
    justify-content: flex-start;
    gap: 4px;
    min-height: 1.75rem;
    padding: 0 3px;
    border: 0;
    border-radius: 10px;
    font-size: 0.6563rem;
    font-weight: 500;
    letter-spacing: -0.02em;
  }
  .terrain button[aria-pressed='true'] {
    background: #fff;
    box-shadow: inset 0 0 0 1.5px var(--ink);
  }
  .terrain .sizes {
    margin-top: 4px;
    padding: 2px;
    border-radius: 12px;
    background: var(--hover);
  }
  .sizes button {
    justify-content: center;
    min-height: 1.5rem;
    background: none;
  }
  .sizes button[aria-pressed='true'] {
    box-shadow: 0 1px 4px rgb(22 22 26 / 0.2);
  }

  .right .view {
    justify-items: center;
    margin-top: auto;
    padding: 6px 4px;
    font-size: 0.6875rem;
    color: var(--muted);
  }
  .view :global(label) {
    flex-direction: column;
    gap: 6px;
    padding: 2px 0 6px;
    line-height: 1.15;
    text-align: center;
    white-space: normal;
  }
  /* Portrait, at the top the real map is fully visible. */
  .view :global(input) {
    width: 1rem;
    height: 5.5rem;
    writing-mode: vertical-lr;
    direction: rtl;
  }
  .view :global(.zoom) {
    flex-direction: column;
  }
  /* In portrait the plus belongs at the top. */
  .view :global(.zoom button:nth-of-type(2)) {
    order: -2;
  }
  .view :global(.zoom output) {
    order: -1;
  }
  .view :global(.zoom button) {
    width: 2.25rem;
    min-height: 1.875rem;
    border-radius: 99px;
  }

  /* Properties and lists float next to the bar, and only as long as they are needed. */
  .props {
    position: absolute;
    z-index: 2;
    top: 58px;
    bottom: 8px;
    width: 17rem;
    pointer-events: none;
  }
  .props.right {
    right: calc(var(--rail) + 16px);
  }
  .props.left {
    left: calc(var(--rail) + 16px);
  }
  .props :global(aside) {
    position: static;
    width: auto;
    border: 0;
    border-radius: var(--radius-panel);
    background: #fff;
    box-shadow:
      0 0 0 1px var(--line),
      0 24px 60px -14px rgb(22 22 26 / 0.45);
    pointer-events: auto;
    scrollbar-width: thin;
    animation: appear 0.25s cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  @keyframes appear {
    from {
      opacity: 0;
      transform: translateY(14px);
    }
  }

  /* Input with a light fringe. It only rotates while typing; the angle applies per element. */
  .composer,
  .composer::before {
    --aura: conic-gradient(from var(--turn), #2f8fe0, #7a5cf0, #d13aa8, #f0933a, #35b6c9, #2f8fe0);
  }
  .composer {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--s2);
    min-height: 3.25rem;
    padding: 0 7px 0 var(--s4);
    border: 1.5px solid transparent;
    border-radius: 26px;
    background:
      linear-gradient(#fff, #fff) padding-box,
      var(--aura) border-box;
  }
  .composer::before {
    content: '';
    position: absolute;
    z-index: -1;
    inset: -2px;
    border-radius: inherit;
    background: var(--aura);
    filter: blur(12px);
    opacity: 0.35;
    transition: opacity 0.3s;
  }
  .composer.listening,
  .composer.listening::before {
    animation: turn 5s linear infinite;
  }
  .composer.listening::before {
    opacity: 0.7;
  }
  @keyframes turn {
    to {
      --turn: 360deg;
    }
  }
  .composer > :global(svg) {
    color: var(--muted);
  }
  .composer input {
    flex: 1;
    min-width: 0;
    height: 2.75rem;
    padding: 0;
    border: 0;
    outline: none;
    background: none;
    font-size: 0.9375rem;
  }
  .send {
    flex: none;
    width: 2.375rem;
    min-height: 2.375rem;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: var(--ink);
    color: #fff;
  }
  .send:hover:not(:disabled) {
    background: var(--accent-dark);
  }
  .send:disabled {
    background: var(--pressed);
    color: var(--muted);
  }
  .found {
    position: absolute;
    z-index: 3;
    right: -2px;
    top: calc(100% + 10px);
    left: -2px;
    max-height: min(32rem, 62vh);
    padding: var(--s2);
    overflow-y: auto;
    border-radius: 20px;
    background: #fff;
    box-shadow:
      0 0 0 1px var(--line),
      0 24px 60px -12px rgb(22 22 26 / 0.4);
    text-align: left;
    scrollbar-width: thin;
    animation: appear 0.2s cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  .found p {
    padding: var(--s2) var(--s3) 2px;
    font-size: var(--text-s);
    color: var(--muted);
  }
  .hit {
    display: flex;
    align-items: center;
    gap: var(--s3);
    min-height: 2.25rem;
    padding: 0 var(--s3);
    border-radius: 12px;
    cursor: pointer;
  }
  .hit[aria-selected='true'] {
    background: var(--hover);
  }
  .hit span {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  kbd {
    font: inherit;
    font-size: var(--text-s);
    color: var(--muted);
  }

  /* In the header: flat, and when unused it holds the next step. */
  header .composer {
    grid-column: 2;
    min-height: 42px;
    padding: 0 5px 0 14px;
  }
  header .composer > :global(svg) {
    flex: none;
  }
  header .composer input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    padding: 0 3rem 0 2.75rem;
    border-radius: inherit;
    cursor: text;
  }
  header .composer:not(.listening) input::placeholder {
    color: transparent;
  }
  header .send {
    position: relative;
    width: 2rem;
    min-height: 2rem;
    margin-left: auto;
  }
  header .composer:not(.listening) .send {
    display: none;
  }
  .step {
    position: relative;
    flex: 1;
    min-width: 0;
    pointer-events: none;
  }
  .step > * {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .step small {
    font-size: 0.6875rem;
    line-height: 1.15;
  }
  .step small > span:not(:empty)::after {
    content: ' · ';
  }
  .voice {
    font-family: var(--font-voice);
    font-size: 0.9375rem;
    /* The dots on the Ü rise above the line. */
    margin-top: -4px;
    padding-top: 4px;
    line-height: 1.1;
  }
  .voice span {
    display: inline-block;
    animation: speak 0.4s calc(var(--i) * 22ms) ease-out backwards;
  }
  @keyframes speak {
    from {
      opacity: 0;
      filter: blur(5px);
      transform: translateY(5px);
    }
  }
  .find {
    position: relative;
    display: flex;
    flex: none;
    align-items: center;
    gap: 6px;
    height: 1.875rem;
    padding: 0 6px 0 12px;
    border-radius: 99px;
    background: var(--hover);
    font-size: var(--text-s);
    pointer-events: none;
  }
  .find b {
    font-weight: 500;
  }
  .find kbd {
    min-width: 1.25rem;
    border-radius: 99px;
    background: #fff;
    line-height: 1.25rem;
    text-align: center;
  }

  .start {
    position: absolute;
    inset: 0;
    z-index: 1;
    display: grid;
    align-content: safe center;
    justify-items: center;
    gap: 1.75rem;
    padding: 3.5rem var(--s4) var(--s4);
    overflow-y: auto;
    background: radial-gradient(#d9d9e2 1px, transparent 1.4px) 0 0 / 18px 18px #fff;
  }
  .switch {
    position: absolute;
    top: var(--s3);
    right: var(--s3);
    display: flex;
  }
  .switch.files {
    right: auto;
    left: var(--s3);
  }
  .start h2 {
    max-width: 15ch;
    font-family: var(--font-voice);
    font-size: clamp(2.25rem, 5vw, 4.375rem);
    font-weight: 400;
    line-height: 0.96;
    letter-spacing: -0.025em;
    text-align: center;
    text-wrap: balance;
  }
  .start .composer {
    width: min(40rem, 100%);
    min-height: 4rem;
    padding: 0 11px 0 1.375rem;
    border-radius: 32px;
  }
  .start .composer input {
    font-size: 1.125rem;
  }
  .start .composer .send {
    width: 2.75rem;
    min-height: 2.75rem;
  }
  .start .found {
    max-height: 20rem;
  }
  .choices {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--s3);
  }
  .choices button {
    flex-direction: column;
    align-items: flex-start;
    gap: 0;
    width: 14.5rem;
    padding: 10px 12px 12px;
    border: 1px solid var(--line);
    border-radius: 20px;
    background: #fff;
    text-align: left;
    white-space: normal;
  }
  .choices button:hover {
    border-color: var(--line-strong);
    background: #fff;
    transform: translateY(-3px);
  }
  .choices svg {
    width: 100%;
    margin-bottom: var(--s2);
    font-family: 'Fira Sans', sans-serif;
  }
  .choices .note {
    font-size: var(--text-s);
  }
  .start > p {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: var(--s3);
  }
  @media (max-height: 760px) {
    .start {
      gap: 1rem;
    }
    .start h2 {
      font-size: clamp(1.875rem, 6vh, 2.875rem);
    }
  }
  /* Narrow: the header shares as needed, the step gets the rest. */
  @media (max-width: 1600px) {
    header {
      grid-template-columns: auto minmax(0, 1fr) auto;
    }
    header .composer {
      justify-self: center;
      width: min(52rem, 100%);
    }
  }
  @media (max-width: 1360px) {
    .file :global(.title) {
      flex-basis: 9rem;
      width: 9rem;
    }
  }
  @media (max-width: 1260px) {
    .find {
      padding: 0 5px;
    }
    .find b {
      display: none;
    }
  }
  @media (max-width: 1180px) {
    header {
      gap: var(--s2);
    }
    /* Long notes need two lines; those push the small line out of the picture. */
    .step {
      max-height: 36px;
      margin-top: -4px;
      padding-top: 4px;
      overflow: hidden;
    }
    .voice {
      font-size: 0.875rem;
      line-height: 16px;
      white-space: normal;
    }
  }
  @media (max-height: 860px) {
    .left nav .tile {
      min-height: 2.375rem;
      gap: 0;
    }
  }
  /* Low: the height limits the map, so the bars may become wider instead of taller. */
  @media (max-height: 740px) {
    .left {
      width: 104px;
    }
    .left nav .tile {
      flex-direction: row;
      justify-content: flex-start;
      gap: 6px;
      min-height: 1.75rem;
      padding: 0 6px;
      border-radius: 10px;
    }
    .rail :global(.tile svg) {
      width: 1.125rem;
      height: 1.125rem;
    }
    .right :global(.tile) {
      min-height: 2.375rem;
    }
    .terrain button {
      min-height: 1.5rem;
      gap: 8px;
      padding: 0 8px;
      font-size: 0.6875rem;
    }
    .terrain .sizes {
      grid-template-columns: 1fr 1fr;
    }
    .sizes button {
      padding: 0;
    }
    .view :global(input) {
      height: 4rem;
    }
  }
</style>
