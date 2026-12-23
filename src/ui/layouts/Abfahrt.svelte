<script lang="ts">
  import '@fontsource-variable/sofia-sans-extra-condensed/wght.css';
  import '@fontsource-variable/sofia-sans/wght.css';
  import { TERRAIN_NAMES } from '../../core/plan.ts';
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
  import { startChoices } from '../start-choices.ts';
  import { TERRAIN_KEYS, TOOLS } from '../tools.ts';
  import './abfahrt.css';

  let { shell, map }: LayoutProps = $props();
  const { editor, actions } = $derived(shell);

  let width = $state(0);
  /** Breit genug: Ansicht und Eigenschaften stehen rechts neben der Karte statt in einer Fußzeile. */
  const wide = $derived(width >= 1100);
  const inset = $derived({ right: wide ? 272 : 0 });
  let footHeight = $state(0);

  // Der Zug steht am gewählten Werkzeug und fährt beim Wechseln dorthin.
  let line = $state<HTMLElement>();
  let lineWidth = $state(0);
  let train = $state<{ at: number; back: boolean } | null>(null);
  $effect(() => {
    if (lineWidth === 0 || !line) return;
    const stop = line.querySelector<HTMLElement>(`[data-stop="${editor.tool}"]`);
    if (!stop) return;
    const at = stop.offsetLeft + stop.offsetWidth / 2;
    if (train?.at !== at) train = { at, back: !!train && at < train.at };
  });

  const start = {
    blank: { run: () => shell.startBlank(), via: 'von Hand' },
    generate: { run: () => shell.generate(), via: 'über Karte und Höhen' },
    example: { run: () => shell.showExamples(), via: 'fertige Pläne' },
  };
</script>

<svelte:window bind:innerWidth={width} />

<div class="abfahrt">
  <header>
    <div class="sign">
      <h1 class="unseen">Dampfross Map-Editor</h1>
      <TitleField {shell} />
      <div class="under">
        <FileMenu entries={shell.fileEntries} />
        <Act action={actions.undo} class="quiet icon" />
        <Act action={actions.redo} class="quiet icon" />
      </div>
    </div>

    <div class="line" bind:this={line} bind:clientWidth={lineWidth}>
      <span class="rail" aria-hidden="true"></span>
      {#if train && !shell.starting}
        <span class={{ train: true, back: train.back }} style:translate="{train.at}px 0" aria-hidden="true"></span>
      {/if}
      <Act action={actions.generate} class="stop end" />
      <nav aria-label="Werkzeuge">
        {#each TOOLS as tool (tool.id)}
          <button class={{ stop: true, change: tool.divided }} data-stop={tool.id} {...toolProps(shell, tool)}>
            <Icon name={tool.id} /><span class="label">{tool.name}</span>
          </button>
        {/each}
      </nav>
      <Act action={actions.places} class="stop change" />
      <Act action={actions.check} class="stop {actions.check.icon}" />
      <Act action={actions.save} class="stop" />
      <Act action={actions.print} class="stop end" />
    </div>
  </header>

  <div class="board">
    <span class="next">Nächster Schritt</span>
    {#key shell.hint}<span class="hint" data-testid="schritt">{shell.hint}</span>{/key}
    {#if !shell.starting && TERRAIN_TOOLS.includes(editor.tool)}
      <div class="branch" role="group" aria-label="Gelände">
        {#each TERRAIN_KEYS as entry (entry.terrain)}
          <button class="quiet" {...terrainProps(shell, entry)}>
            <Swatch terrain={entry.terrain} />{TERRAIN_NAMES[entry.terrain]}
          </button>
        {/each}
      </div>
      {#if editor.tool === 'brush'}
        <div class="branch sizes" role="group" aria-label="Pinselbreite">
          {#each BRUSH_SIZES as entry (entry.size)}
            <button class="quiet" {...sizeProps(shell, entry)}>{entry.name}</button>
          {/each}
        </div>
      {/if}
    {/if}
  </div>

  <main style:--foot="{wide ? footHeight : 0}px">
    {@render map({ inset })}
    <Inspector {editor} findings={shell.findings} />
    {#if shell.starting}
      <section class="start" aria-labelledby="start">
        <div class="poster">
          <h2 id="start">Abfahrt</h2>
          <p class="cols" aria-hidden="true"><span>Gleis</span><span>Ziel</span><span>Weg</span></p>
          <ul>
            {#each startChoices() as { id, title, text }, i (id)}
              <li>
                <button type="button" class="quiet row" onclick={start[id].run}>
                  <span class="track" aria-hidden="true">{i + 1}</span>
                  <b>{title}</b>
                  <span class="via"><strong>{start[id].via}</strong>{text}</span>
                </button>
              </li>
            {/each}
            <li>
              <button type="button" class="quiet row" onclick={() => shell.openFile()}>
                <span class="track" aria-hidden="true">4</span>
                <b>Datei öffnen</b>
                <span class="via"><strong>vom Rechner</strong>Oder die Plandatei einfach hierher ziehen.</span>
              </button>
            </li>
          </ul>
        </div>
      </section>
    {/if}
    <Notice {shell} />
  </main>

  <footer class={{ wide }} bind:clientHeight={footHeight}>
    {#if !shell.starting}
      <Saved {shell} />
      <span class="field tabular" data-testid="feld">{shell.hoverText}</span>
      <Blend {shell} />
      <Zoom {shell} />
    {/if}
    <Act action={actions.help} class="quiet icon" />
    <Switcher {shell} />
  </footer>
</div>

<style>
  .abfahrt {
    display: grid;
    grid-template-rows: auto auto minmax(0, 1fr) auto;
    position: relative;
    height: 100vh;
  }
  header {
    z-index: 2;
    display: grid;
    grid-template-columns: clamp(11rem, 17vw, 17rem) minmax(0, 1fr);
    background: var(--signal);
  }
  .sign {
    display: grid;
    align-content: center;
    padding: var(--s1) var(--s3) var(--s1) var(--s4);
    border-right: 2px solid var(--ink);
  }
  .sign :global(.title) {
    width: 100%;
    height: 2.25rem;
    margin-left: calc(-1 * var(--s2));
    font-family: var(--font-sign);
    font-size: 2.25rem;
    font-weight: 800;
    line-height: 1;
    letter-spacing: -0.01em;
  }
  .under {
    display: flex;
    align-items: center;
    margin-left: calc(-1 * var(--s3) - 1px);
  }
  .under :global(button) {
    min-height: 1.75rem;
  }
  .under :global(button.quiet:hover:not(:disabled)),
  .sign :global(.title:hover:not(:disabled, :focus)) {
    background: rgb(17 17 17 / 0.12);
  }
  .under :global(.menu > button) {
    font-weight: 700;
  }
  .under :global(button:disabled) {
    color: rgb(17 17 17 / 0.45);
  }

  /* Die Linie: ein Gleis, Halte in gleichem Abstand, unterwegs der Zug. */
  .line {
    position: relative;
    display: flex;
    height: 5.375rem;
    padding: 0 var(--s2);
  }
  nav {
    display: contents;
  }
  .rail {
    position: absolute;
    top: 2.125rem;
    right: calc(var(--s2) + 2rem);
    left: calc(var(--s2) + 2rem);
    height: 6px;
    background: var(--ink);
  }
  .train {
    position: absolute;
    top: 0.75rem;
    left: -2rem;
    width: 4rem;
    height: 3rem;
    border-radius: 10px 24px 8px 10px;
    background: var(--ink);
    transition: translate 0.55s cubic-bezier(0.5, 0, 0.15, 1);
  }
  .train.back {
    border-radius: 24px 10px 10px 8px;
  }
  /* Räder. */
  .train::after {
    content: '';
    position: absolute;
    right: 12px;
    bottom: -5px;
    left: 12px;
    height: 7px;
    background: radial-gradient(circle at 5px 2px, var(--ink) 4.5px, transparent 5px) 0 0 / 14px 7px space;
  }
  .line :global(.stop) {
    position: relative;
    flex: 1 1 0;
    flex-direction: column;
    gap: 0.6rem;
    min-width: 0;
    height: 100%;
    padding: 0.5rem 0 0;
    justify-content: flex-start;
    border: 0;
    border-radius: 0;
    background: none;
    font-family: var(--font-sign);
    font-size: 1.125rem;
    font-weight: 700;
    line-height: 1;
  }
  .line :global(.stop > svg) {
    box-sizing: content-box;
    margin-top: 0.4rem;
    padding: 0.4rem;
    border: 3px solid var(--ink);
    border-radius: 50%;
    background: #fff;
    transition:
      background-color 0.2s,
      transform 0.2s;
  }
  .line :global(.stop.end > svg) {
    border-radius: 4px;
  }
  .line :global(.stop:hover:not(:disabled) > svg) {
    transform: scale(1.12);
  }
  .line :global(.stop:disabled) {
    color: rgb(17 17 17 / 0.62);
  }
  .line :global(.stop:disabled > svg) {
    background: #fff3a8;
  }
  .line :global(.stop[data-stop][aria-pressed='true'] > svg) {
    border-color: transparent;
    background: transparent;
    color: var(--signal);
    transform: scale(1.15);
    transition-delay: 0.25s;
  }
  .line :global(.stop[data-stop][aria-pressed='true'] .label) {
    padding: 2px 7px 3px;
    margin: -2px 0;
    background: var(--ink);
    color: var(--signal);
  }
  .line :global(.stop:not([data-stop])[aria-pressed='true'] > svg) {
    background: var(--ink);
    color: var(--signal);
  }
  /* Vor einer neuen Gruppe eine Weiche. */
  .line :global(.change::before) {
    content: '';
    position: absolute;
    top: 1.625rem;
    left: -3px;
    width: 6px;
    height: 1.375rem;
    background: var(--ink);
  }
  .line :global(.stop:focus-visible) {
    outline-offset: -4px;
  }
  .line :global(.count) {
    position: absolute;
    top: 0.5rem;
    left: calc(50% + 0.6rem);
    min-width: 1.375rem;
    padding: 2px 5px;
    border-radius: 1rem;
    background: var(--error);
    color: #fff;
  }
  .line :global(.warning .count) {
    background: var(--ink);
  }

  .board {
    z-index: 1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 var(--s4);
    min-height: 2.75rem;
    overflow: hidden;
    border-bottom: 2px solid var(--ink);
    background: #fff;
  }
  .next {
    align-self: stretch;
    display: grid;
    flex: 0 0 clamp(11rem, 17vw, 17rem);
    align-items: center;
    padding: 0 var(--s4);
    background: var(--ink);
    font-family: var(--font-sign);
    font-size: 1.25rem;
    font-weight: 700;
    color: var(--signal);
  }
  .hint {
    flex: 1 1 22rem;
    min-width: 0;
    padding: var(--s1) 0;
    font-size: 1rem;
    font-weight: 650;
    line-height: 1.2;
    animation: flap 0.32s cubic-bezier(0.2, 0.8, 0.2, 1);
    transform-origin: top;
  }
  @keyframes flap {
    from {
      opacity: 0;
      transform: perspective(300px) rotateX(-80deg);
    }
  }
  .branch {
    display: flex;
    align-self: stretch;
    border-left: 1px solid var(--line);
  }
  .branch button {
    --swatch: 1.125rem;
    gap: 6px;
    min-height: 2.75rem;
    padding: 0 0.7rem;
    border: 0;
    border-radius: 0;
    font-family: var(--font-sign);
    font-size: 1.125rem;
    font-weight: 700;
  }
  .branch button[aria-pressed='true'],
  .branch button[aria-pressed='true']:hover {
    background: var(--signal);
    box-shadow: inset 0 -4px var(--ink);
  }
  .branch button:focus-visible {
    outline-offset: -4px;
  }

  main {
    position: relative;
    min-height: 0;
    overflow: hidden;
  }
  main > :global(aside) {
    max-height: calc(100% - var(--foot));
    border: 0;
    border-left: 2px solid var(--ink);
    border-bottom: 2px solid var(--ink);
    animation: pull 0.26s cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  main > :global(aside h2) {
    font-family: var(--font-sign);
    font-size: 1.375rem;
    line-height: 1.1;
  }
  @keyframes pull {
    from {
      transform: translateX(100%);
    }
  }
  footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0 var(--s4);
    min-height: 2.25rem;
    padding: 0 var(--s2) 0 var(--s4);
    background: #fff;
    border-top: 1px solid var(--line);
    font-size: var(--text-s);
    color: var(--muted);
  }
  footer > :global(* + .switcher) {
    margin-left: calc(-1 * var(--s3));
  }
  /* Kleines Schild unten rechts, im Platz neben der Karte. */
  .wide {
    position: absolute;
    right: 0;
    bottom: 0;
    gap: 0;
    width: var(--panel-width);
    padding: var(--s2) var(--s2) var(--s1) var(--s4);
    border: 0;
    background: none;
  }
  .wide > :global(.saved),
  .wide > .field,
  .wide > :global(label) {
    flex: 0 0 100%;
  }
  .wide > .field {
    order: -1;
    min-height: 1.2rem;
    font-weight: 700;
    color: var(--ink);
  }
  .wide > :global(.zoom) {
    flex: 1;
    margin-left: -0.6rem;
  }
  .field {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .start {
    position: absolute;
    inset: 0;
    display: grid;
    padding: clamp(1rem, 4vh, 3rem) var(--s4);
    overflow-y: auto;
    background: var(--desk);
  }
  .poster {
    width: min(64rem, 100%);
    margin: auto;
    background: var(--signal);
    box-shadow: 0 20px 50px rgb(0 0 0 / 0.18);
    animation: unfurl 0.5s cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  @keyframes unfurl {
    from {
      clip-path: inset(0 0 100% 0);
    }
    to {
      clip-path: inset(-60px);
    }
  }
  .poster h2 {
    padding: 1rem 1.75rem 0.75rem;
    font-family: var(--font-sign);
    font-size: clamp(3.5rem, 9vw, 7rem);
    font-weight: 900;
    line-height: 0.85;
    letter-spacing: -0.02em;
  }
  .cols,
  .row {
    display: grid;
    grid-template-columns: 4.5rem minmax(0, 1.1fr) minmax(0, 1fr);
    gap: var(--s4);
    width: 100%;
    padding: 0 1.75rem;
  }
  .cols {
    font-size: var(--text-s);
    font-weight: 700;
    line-height: 2;
  }
  .poster li {
    border-top: 2px solid var(--ink);
  }
  .row {
    align-items: center;
    justify-items: start;
    min-height: 5rem;
    border-radius: 0;
    text-align: left;
    white-space: normal;
    transition: padding-left 0.25s cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  .row:hover:not(:disabled) {
    padding-left: 2.75rem;
    background: #ffe95c;
  }
  .row:focus-visible {
    outline-offset: -6px;
  }
  .track {
    display: grid;
    place-items: center;
    width: 3rem;
    height: 3rem;
    background: var(--ink);
    font-family: var(--font-sign);
    font-size: 2.25rem;
    font-weight: 800;
    line-height: 1;
    color: #fff;
  }
  .row b {
    font-family: var(--font-sign);
    font-size: clamp(1.6rem, 3.4vw, 2.6rem);
    line-height: 1;
  }
  .via strong {
    display: block;
  }

  @media (max-width: 1240px) {
    .next {
      flex-basis: auto;
    }
    .branch button {
      padding: 0 0.5rem;
    }
  }
  @media (max-width: 1100px) {
    .next {
      display: none;
    }
    .hint {
      flex: 1 0 100%;
      padding: 6px var(--s4) 2px;
    }
    .branch {
      border: 0;
    }
    .branch button {
      min-height: 2.25rem;
    }
    header {
      grid-template-columns: 9.5rem minmax(0, 1fr);
    }
    .line :global(.stop) {
      font-size: 0.9rem;
    }
    .line :global(.stop[data-stop][aria-pressed='true'] .label) {
      padding-inline: 3px;
    }
    .sign :global(.title) {
      font-size: 1.625rem;
    }
    .train {
      left: -1.6rem;
      width: 3.2rem;
    }
  }
  /* Zu eng für alle Namen: Nur der Halt mit dem Zug zeigt seinen, die übrigen beim Zeigen. */
  @media (max-width: 940px) {
    .line :global(.stop:not([aria-pressed='true'], :hover, :focus-visible) .label) {
      opacity: 0;
    }
    .line :global(.stop:is(:hover, :focus-visible)) {
      z-index: 1;
    }
    .line :global(.stop > svg) {
      padding: 0.25rem;
      margin-top: 0.55rem;
    }
  }
</style>
