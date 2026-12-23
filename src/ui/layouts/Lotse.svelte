<script lang="ts">
  import '@fontsource-variable/geist/wght.css';
  import '@fontsource/instrument-serif/400.css';
  import { TERRAIN_NAMES } from '../../core/plan.ts';
  import { findCommands, suggest, type Command } from '../commands.ts';
  import FileMenu from '../FileMenu.svelte';
  import Icon from '../Icon.svelte';
  import Inspector from '../Inspector.svelte';
  import Act from '../parts/Act.svelte';
  import Blend from '../parts/Blend.svelte';
  import Notice from '../parts/Notice.svelte';
  import Saved from '../parts/Saved.svelte';
  import Swatch from '../parts/Swatch.svelte';
  import Switcher from '../parts/Switcher.svelte';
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
  import './lotse.css';

  let { shell, map }: LayoutProps = $props();
  const { editor, actions } = $derived(shell);

  let width = $state(0);
  /** Spalte eingeklappt: nur Werkzeuge und Eingabe, schwebend über der Karte. */
  let folded = $state(false);
  // Auf schmalen Fenstern beginnt sie eingeklappt, damit die Karte Platz hat.
  const narrow = $derived(width > 0 && width < 1100);
  $effect(() => {
    folded = narrow;
  });
  let barHeight = $state(0);
  const inset = $derived(folded ? { top: 52, bottom: barHeight + 8 } : {});

  const painting = $derived(TERRAIN_TOOLS.includes(editor.tool));
  const suggestions = $derived(shell.starting ? [] : suggest(shell));

  // Eingabezeile: Stichwort tippen, Vorschlag wählen, Eingabetaste.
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

  /** `/` und Strg + K springen von überall in die Eingabezeile. */
  function onshortcut(event: KeyboardEvent): void {
    const slash = event.key === '/' && !(event.target as Element).matches?.('input, select, textarea');
    if (!slash && !(event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey))) return;
    if (document.querySelector('dialog[open]')) return;
    event.preventDefault();
    input?.focus();
  }

  const start = {
    blank: () => shell.startBlank(),
    generate: () => shell.generate(),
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
      onblur={() => (listening = false)}
      oninput={() => {
        listening = true;
        active = 0;
      }}
      {onkeydown}
    />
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
              <!-- Die Tastatur bleibt im Eingabefeld, dort laufen Pfeile und Eingabetaste. -->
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

{#snippet tools()}
  <nav class="strip" aria-label="Werkzeuge">
    {#each TOOLS as tool (tool.id)}
      <button {...toolProps(shell, tool)}><Icon name={tool.id} /><span>{tool.name}</span></button>
    {/each}
  </nav>
{/snippet}

{#snippet terrain()}
  <div class="terrain">
    <div class="swatches" role="group" aria-label="Gelände">
      {#each TERRAIN_KEYS as entry (entry.terrain)}
        <button {...terrainProps(shell, entry)}><Swatch terrain={entry.terrain} /><span>{TERRAIN_NAMES[entry.terrain]}</span></button>
      {/each}
    </div>
    {#if editor.tool === 'brush'}
      <div class="sizes" role="group" aria-label="Pinselbreite">
        {#each BRUSH_SIZES as entry (entry.size)}<button {...sizeProps(shell, entry)}>{entry.name}</button>{/each}
      </div>
    {/if}
  </div>
{/snippet}

{#snippet view()}
  <div class="corner"><Blend {shell} /><Zoom {shell} /></div>
{/snippet}

{#snippet voice()}
  <!-- Wort für Wort eingeblendet; vorgelesen wird der ganze Satz. -->
  {#key shell.hint}
    <p class="voice" data-testid="schritt">
      {#each shell.hint.split(' ') as word, i (i)}<span style:--i={i}>{word}</span>{' '}{/each}
    </p>
  {/key}
{/snippet}

<div
  class={{
    lotse: true,
    folded,
    starting: shell.starting,
    seen: editor.plan.geo && editor.mapOpacity > 0,
  }}
>
  <main style:--notice-bottom={folded && !shell.starting ? `${barHeight + 24}px` : undefined}>
    {@render map({ inset })}
    {#if !shell.starting && !folded}{@render view()}{/if}
    <Notice {shell} />
  </main>

  {#if shell.starting}
    <section class="start" aria-labelledby="start">
      <div class="switch"><Act action={actions.help} class="quiet icon" /><Switcher {shell} /></div>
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
      </p>
    </section>
  {:else}
    <div class="column">
      <header>
        <h1 class="unseen">Dampfross Map-Editor</h1>
        <div class="bar">
          <FileMenu entries={shell.fileEntries} />
          <Act action={actions.undo} class="quiet icon" />
          <Act action={actions.redo} class="quiet icon" />
          <span class="space"></span>
          <Act action={actions.help} class="quiet icon" />
          <Switcher {shell} />
          <button
            type="button"
            class="quiet icon"
            aria-pressed={folded}
            title={folded ? 'Spalte ausklappen' : 'Spalte einklappen, mehr Platz für die Karte'}
            onclick={() => (folded = !folded)}
            ><Icon name={folded ? 'unfold' : 'fold'} /><span class="label">Spalte einklappen</span></button
          >
        </div>
        <div class="naming"><TitleField {shell} /><small><Saved {shell} /></small></div>
        {#if folded}
          <div class="say">{@render voice()}<small class="field tabular" data-testid="feld">{shell.hoverText}</small></div>
        {/if}
        <div class="bar plan">
          <Act action={actions.places} class="quiet" />
          <Act action={actions.check} class="quiet {actions.check.icon}" />
          <Act action={actions.generate} class="quiet" />
          <Act action={actions.save} class="quiet" />
          <Act action={actions.print} class="primary" />
        </div>
      </header>

      <div class="talk">
        {#if !folded}
          {@render voice()}
          <small class="field tabular" data-testid="feld">{shell.hoverText}</small>
          {#if painting}{@render terrain()}{/if}
          {#if suggestions.length}
            <div class="ideas" role="group" aria-label="Vorschläge">
              {#each suggestions as { label, icon, run: go } (label)}
                <button type="button" onclick={go}><Icon name={icon} />{label}</button>
              {/each}
            </div>
          {/if}
        {/if}
        <Inspector {editor} findings={shell.findings} />
      </div>

      <div class="desk" bind:clientHeight={barHeight}>
        {#if folded && painting}{@render terrain()}{/if}
        {@render tools()}
        {@render composer('Meer, Berlin, drucken …')}
        {#if folded}{@render view()}{/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .lotse {
    position: relative;
    display: grid;
    grid-template-columns: 20.5rem minmax(0, 1fr);
    height: 100vh;
    background: #fff;
  }
  .lotse.folded,
  .lotse.starting {
    grid-template-columns: minmax(0, 1fr);
  }
  main {
    position: relative;
    grid-row: 1;
    grid-column: -2 / -1;
    min-width: 0;
    overflow: hidden;
    background: radial-gradient(#cfcfd8 1px, transparent 1.4px) 0 0 / 18px 18px var(--desk);
  }
  .lotse:not(.folded, .starting) main {
    margin: 10px 10px 10px 0;
    border-radius: 22px;
  }
  .starting main {
    visibility: hidden;
  }
  .corner {
    position: absolute;
    right: 12px;
    bottom: 12px;
    display: flex;
    align-items: center;
    gap: var(--s3);
    padding: 2px 4px 2px 14px;
    border-radius: 99px;
    background: rgb(255 255 255 / 0.94);
    box-shadow: 0 6px 20px -6px rgb(22 22 26 / 0.3);
    font-size: var(--text-s);
    color: var(--muted);
  }
  .corner:not(:has(label)) {
    padding-left: 4px;
  }
  .corner :global(input) {
    width: 5rem;
  }

  .column {
    z-index: 1;
    display: flex;
    grid-row: 1;
    grid-column: 1;
    flex-direction: column;
    min-height: 0;
    padding: var(--s3) var(--s4) var(--s4);
  }
  header {
    flex: none;
  }
  .bar {
    display: flex;
    align-items: center;
    gap: 2px;
    margin-left: calc(-1 * var(--s3));
  }
  .bar :global(button) {
    border-radius: 99px;
  }
  .space {
    flex: 1;
  }
  .naming {
    margin: var(--s2) 0 var(--s3);
  }
  .naming :global(.title) {
    width: calc(100% + var(--s2));
    height: 2.75rem;
    margin-left: calc(-1 * var(--s2));
    font-family: var(--font-voice);
    font-size: 2.375rem;
    line-height: 1;
  }
  /* Fünf Wege aus dem Plan, die Namen stehen unter den Zeichen. */
  .plan {
    gap: 4px;
    margin: 0 -4px;
  }
  .plan :global(button) {
    position: relative;
    flex: 1 1 0;
    flex-direction: column;
    gap: 2px;
    min-height: 3.375rem;
    padding: 0;
    border-radius: 14px;
    font-size: 0.6875rem;
    font-weight: 500;
  }
  .plan :global([aria-pressed='true']) {
    background: var(--pressed);
  }
  .plan :global(.error:not(:disabled) svg) {
    color: var(--error);
  }
  .plan :global(.warning:not(:disabled) svg) {
    color: var(--warning);
  }
  .plan :global(.count) {
    position: absolute;
    top: 4px;
    left: calc(50% + 6px);
    min-width: 1.125rem;
    border-radius: 1rem;
    background: var(--ink);
    line-height: 1.125rem;
    text-align: center;
    color: #fff;
  }

  .talk {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    gap: var(--s3);
    min-height: 0;
    margin: var(--s4) calc(-1 * var(--s4)) 0;
    padding: var(--s4);
    overflow-y: auto;
    border-top: 1px solid var(--line);
    scrollbar-width: thin;
  }
  .talk > :global(*) {
    flex: none;
  }
  .voice {
    /* Platz für drei Zeilen, damit darunter nichts springt. */
    min-height: 3.5em;
    font-family: var(--font-voice);
    font-size: 1.625rem;
    line-height: 1.16;
    letter-spacing: -0.005em;
    text-wrap: pretty;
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
  .field {
    min-height: 1.1rem;
    margin-top: calc(-1 * var(--s2));
  }
  .ideas {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .ideas button {
    gap: 6px;
    min-height: 2rem;
    border-radius: 99px;
  }

  /* Eigenschaften und Listen stehen im Gespräch statt über der Karte. */
  .talk :global(aside) {
    position: static;
    width: auto;
    max-height: none;
    border: 1px solid var(--line);
    border-radius: var(--radius-panel);
    animation: appear 0.3s cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  /* Unter der Ansage, vor Gelände und Vorschlägen. */
  .talk :is(.terrain, .ideas) {
    order: 1;
  }
  .talk :global(aside .open) {
    min-height: 0;
  }
  @keyframes appear {
    from {
      opacity: 0;
      transform: translateY(14px);
    }
  }

  .desk {
    display: grid;
    flex: none;
    isolation: isolate;
    gap: var(--s3);
    margin: 0 calc(-1 * var(--s2));
  }
  .strip {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 2px;
  }
  .strip button {
    flex-direction: column;
    gap: 1px;
    min-height: 3rem;
    padding: 0;
    border-color: transparent;
    border-radius: 14px;
    background: none;
    font-size: 0.6875rem;
    font-weight: 500;
    letter-spacing: -0.02em;
  }
  .strip button:hover {
    background: var(--hover);
  }
  .strip button[aria-pressed='true'] {
    background: var(--ink);
    color: #fff;
  }
  .terrain {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s2);
  }
  .swatches {
    --swatch: 1.625rem;
    display: grid;
    flex: 1 0 100%;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 2px;
  }
  .swatches button {
    flex-direction: column;
    gap: 2px;
    padding: 6px 0 4px;
    border-color: transparent;
    border-radius: 14px;
    font-size: 0.6875rem;
    font-weight: 500;
  }
  .swatches button[aria-pressed='true'] {
    border-color: var(--ink);
    background: #fff;
    box-shadow: inset 0 0 0 1px var(--ink);
  }
  .sizes {
    display: flex;
    padding: 3px;
    border-radius: 99px;
    background: var(--hover);
  }
  .sizes button {
    min-height: 1.75rem;
    border: 0;
    border-radius: 99px;
    background: none;
    font-size: var(--text-s);
  }
  .sizes button[aria-pressed='true'] {
    background: #fff;
    box-shadow: 0 1px 4px rgb(22 22 26 / 0.2);
  }

  /* Eingabe mit Lichtsaum. Er dreht sich nur, solange man tippt; der Winkel gilt je Element. */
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
    bottom: calc(100% + 10px);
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

  /* Eingeklappt: oben zwei kleine Leisten, unten Werkzeuge und Eingabe. */
  .folded .column {
    position: absolute;
    inset: 0;
    padding: 0;
    pointer-events: none;
  }
  .folded header {
    display: flex;
    align-items: center;
    gap: var(--s2);
    padding: 8px;
  }
  .folded header .bar {
    margin: 0;
    padding: 3px;
    border-radius: 99px;
    background: rgb(255 255 255 / 0.94);
    box-shadow: 0 6px 20px -8px rgb(22 22 26 / 0.3);
    pointer-events: auto;
  }
  .folded .naming {
    flex: 0 1 13rem;
    min-width: 0;
    margin: 0;
    pointer-events: auto;
  }
  .folded .naming :global(.title) {
    height: 2.5rem;
    margin: 0;
    font-size: 1.625rem;
  }
  .folded .naming small {
    display: none;
  }
  .folded .plan :global(button) {
    flex: none;
    width: 2.25rem;
    min-height: 2.25rem;
    border-radius: 99px;
  }
  .folded .plan :global(.label) {
    position: absolute;
    width: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .folded .talk {
    align-items: flex-end;
    margin: 0;
    padding: 0 10px;
    overflow: visible;
    border: 0;
  }
  .folded .talk :global(aside) {
    width: 17rem;
    max-height: 100%;
    box-shadow: 0 20px 50px -14px rgb(22 22 26 / 0.45);
    pointer-events: auto;
  }
  .folded .say {
    flex: 1;
    min-width: 0;
    text-align: center;
  }
  .folded .voice {
    min-height: 0;
    font-size: 1.1875rem;
    line-height: 1.05;
    text-wrap: balance;
  }
  .folded .say .field {
    display: block;
    min-height: 1rem;
    margin: 0;
    line-height: 1;
  }
  /* Scheint die echte Karte durch, reicht sie bis unter die Schrift; dann braucht die einen Grund. */
  .folded.seen :is(.naming, .say) {
    border-radius: 14px;
    background: rgb(255 255 255 / 0.92);
  }
  .folded .desk {
    grid-template: 'strip terrain composer view' / auto auto minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--s2) var(--s3);
    margin: 0 10px 10px;
    padding: 6px 12px 6px 10px;
    border-radius: 32px;
    background: #fff;
    box-shadow: 0 14px 44px -12px rgb(22 22 26 / 0.4);
    pointer-events: auto;
  }
  .folded .composer {
    grid-area: composer;
  }
  .folded .corner {
    position: static;
    grid-area: view;
    justify-self: end;
    padding: 0;
    background: none;
    box-shadow: none;
  }
  .folded .strip {
    display: flex;
    grid-area: strip;
  }
  .folded .strip button {
    width: 2.625rem;
    min-height: 2.625rem;
  }
  /* Das gewählte Werkzeug nennt seinen Namen, die übrigen im Tooltip. */
  .folded .strip button[aria-pressed='true'] {
    flex-direction: row;
    gap: 6px;
    width: auto;
    padding: 0 var(--s3);
    font-size: var(--text-s);
  }
  .folded :is(.strip button:not([aria-pressed='true']), .swatches button) span {
    position: absolute;
    width: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .folded .terrain {
    grid-area: terrain;
    flex-wrap: nowrap;
    align-items: center;
  }
  .folded .swatches {
    flex: none;
    grid-template-columns: repeat(5, 2.5rem);
  }
  .folded .swatches button {
    min-height: 2.5rem;
    padding: 0;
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
  .start h2 {
    max-width: 15ch;
    font-family: var(--font-voice);
    font-size: clamp(2.75rem, 6.4vw, 5.5rem);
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
    top: calc(100% + 10px);
    bottom: auto;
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
    width: 15.5rem;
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
      font-size: clamp(2.25rem, 7.4vh, 3.5rem);
    }
    .lotse:not(.folded) .voice {
      font-size: 1.25rem;
    }
    .lotse:not(.folded) .naming :global(.title) {
      font-size: 1.75rem;
    }
  }
  @media (max-width: 1240px) {
    .folded .desk {
      grid-template: 'terrain view' 'strip composer' / auto minmax(0, 1fr);
      border-radius: 28px;
    }
    .folded .terrain {
      margin: -2px 0;
    }
    .folded .voice {
      font-size: 1.0625rem;
    }
    .folded .say .field {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }
  @media (max-width: 940px) {
    .folded .naming {
      flex-basis: 7rem;
    }
    .folded .naming :global(.title) {
      font-size: 1.25rem;
    }
    .folded .voice {
      font-size: 0.9375rem;
    }
  }
</style>
