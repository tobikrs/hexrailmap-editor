<script lang="ts">
  import '@fontsource-variable/instrument-sans/wght.css';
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
  import { SKETCH, startChoices } from '../start-choices.ts';
  import { TERRAIN_KEYS, TOOLS } from '../tools.ts';
  import './aurora.css';

  let { shell, map }: LayoutProps = $props();
  const { editor, actions } = $derived(shell);

  let width = $state(0);
  let footHeight = $state(0);
  const inset = $derived({
    top: 60,
    right: width >= 1100 ? 288 : 0,
    // Die Karte hält selbst Abstand, der Fuß bringt seinen eigenen mit.
    bottom: Math.max(0, footHeight - 10),
  });

  /** Reichweite der Lupe im Dock in Bildpunkten. */
  const REACH = 110;
  let dock = $state<HTMLElement>();

  /** Symbole wachsen, je näher der Zeiger kommt. Direkt am Element, damit nichts neu gerechnet wird. */
  function swell(event: PointerEvent): void {
    if (event.pointerType !== 'mouse') return;
    for (const item of dock!.querySelectorAll<HTMLElement>('.item')) {
      const box = item.getBoundingClientRect();
      const away = Math.abs(event.clientX - (box.left + box.width / 2));
      item.style.setProperty('--near', String(Math.max(0, 1 - away / REACH)));
    }
  }
  function settle(): void {
    for (const item of dock!.querySelectorAll<HTMLElement>('.item')) item.style.removeProperty('--near');
  }

  const start = {
    blank: () => shell.startBlank(),
    generate: () => shell.generate(),
    example: () => shell.showExamples(),
  };
</script>

<svelte:window bind:innerWidth={width} />

<div class={{ aurora: true, starting: shell.starting }}>
  <div class="sky" aria-hidden="true"><i></i><i></i><i></i></div>
  <main>{@render map({ inset })}</main>

  <header>
    <div class="glass file">
      <svg class="logo" viewBox="0 0 28 31" aria-hidden="true">
        <defs>
          <linearGradient id="aurora-logo" x1="0" y1="0" x2="1" y2="1">
            <stop stop-color="#4a3ce0" /><stop offset="1" stop-color="#c02f9f" />
          </linearGradient>
        </defs>
        <path d="M14 2.500l11 6.250v13.500L14 28.500 3 22.250V8.750z" fill="url(#aurora-logo)" stroke="url(#aurora-logo)" stroke-width="3" stroke-linejoin="round" />
        <path d="M9 19.500h10M11 23l1.500-3.500M17 23l-1.500-3.500M10 9.500h8v7h-8z" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
      <h1 class="unseen">Dampfross Map-Editor</h1>
      <FileMenu entries={shell.fileEntries} />
      <TitleField {shell} />
      <Act action={actions.undo} class="quiet icon" />
      <Act action={actions.redo} class="quiet icon" />
    </div>
    <div class="glass actions">
      <Act action={actions.places} class="quiet fold" />
      <Act action={actions.check} class="quiet fold {actions.check.icon}" />
      <Act action={actions.save} class="quiet fold" />
      <Act action={actions.print} class="quiet fold" />
      <Act action={actions.generate} class="primary spark" />
      <Act action={actions.help} class="quiet icon" />
      <Switcher {shell} />
    </div>
  </header>

  <div class="props" style:bottom="{footHeight}px"><Inspector {editor} findings={shell.findings} /></div>

  {#if shell.starting}
    <section class="start" aria-labelledby="start">
      <h2 id="start">Womit möchtest du beginnen?</h2>
      <div class="choices">
        {#each startChoices() as { id, title, text, drawing } (id)}
          <button type="button" class="glass card" onclick={start[id]}>
            <span class="view">
              <svg viewBox="2 2 {SKETCH.width - 4} {SKETCH.height - 4}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">{@html drawing}</svg>
            </span>
            <b>{title}</b>
            <span class="note">{text}</span>
          </button>
        {/each}
      </div>
      <p>
        Oder eine Plandatei hierher ziehen.
        <button type="button" class="quiet link" onclick={() => shell.openFile()}>Datei öffnen</button>
      </p>
    </section>
  {:else}
    <footer bind:clientHeight={footHeight}>
      <div class="side">
        <div class="glass hint">
          <span data-testid="schritt">{shell.hint}</span>
          <small class="tabular" data-testid="feld">{shell.hoverText}</small>
          <!-- Weicht der Angabe zum Feld, sobald der Zeiger auf der Karte ist. -->
          <small><Saved {shell} /></small>
        </div>
      </div>

      <nav class="glass dock" aria-label="Werkzeuge" bind:this={dock} onpointermove={swell} onpointerleave={settle}>
        <div class="row">
          {#each TOOLS as tool (tool.id)}
            {#if tool.divided}<hr />{/if}
            <button class="item tool" {...toolProps(shell, tool)} title={undefined} aria-label={tool.name} data-tip="{tool.title}  {tool.key}">
              <Icon name={tool.id} /><span class="name">{tool.name}</span>
            </button>
          {/each}
        </div>
        {#if TERRAIN_TOOLS.includes(editor.tool)}
          <div class="row tray" role="group" aria-label="Gelände">
            {#each TERRAIN_KEYS as entry (entry.terrain)}
              <button class="item terrain" {...terrainProps(shell, entry)} title={undefined} aria-label={TERRAIN_NAMES[entry.terrain]} data-tip="{TERRAIN_NAMES[entry.terrain]}  {entry.key}">
                <Swatch terrain={entry.terrain} />
              </button>
            {/each}
            {#if editor.tool === 'brush'}
              <div class="sizes" role="group" aria-label="Pinselbreite">
                {#each BRUSH_SIZES as entry (entry.size)}
                  <button {...sizeProps(shell, entry)}>{entry.name}</button>
                {/each}
              </div>
            {/if}
          </div>
        {/if}
      </nav>

        <div class="side end">
        {#if editor.plan.geo}<div class="glass status"><Blend {shell} /></div>{/if}
        <div class="glass status"><Zoom {shell} /></div>
      </div>
    </footer>
  {/if}
  <Notice {shell} />
</div>

<style>
  .aurora {
    position: relative;
    height: 100vh;
    overflow: hidden;
    background: #e9ebfd;
  }
  main {
    position: absolute;
    inset: 0;
  }

  /* Weiche Farbflecken. Bewegt nur in der Startansicht, beim Zeichnen bleibt der Grund ruhig. */
  .sky,
  .sky i {
    position: absolute;
    inset: 0;
  }
  .sky i:nth-child(1) {
    background: radial-gradient(55% 70% at 8% 12%, #bcd4ff, transparent 72%);
  }
  .sky i:nth-child(2) {
    background: radial-gradient(50% 65% at 96% 18%, #ecc9fb, transparent 72%);
  }
  .sky i:nth-child(3) {
    background:
      radial-gradient(55% 60% at 84% 104%, #ffd2bd, transparent 72%),
      radial-gradient(50% 50% at 18% 104%, #c3f0e4, transparent 72%);
  }
  .starting .sky i {
    animation: drift 14s ease-in-out infinite alternate;
  }
  .starting .sky i:nth-child(2) {
    animation-duration: 19s;
    animation-direction: alternate-reverse;
  }
  @keyframes drift {
    from {
      transform: translate(-4%, -3%) scale(1.05);
    }
    to {
      transform: translate(6%, 5%) scale(1.25);
    }
  }

  .glass {
    border-radius: var(--radius-panel);
    background: var(--glass);
    box-shadow:
      var(--glass-edge),
      0 10px 30px -8px rgb(48 40 120 / 0.28);
    backdrop-filter: blur(18px) saturate(1.5);
  }

  header {
    position: absolute;
    z-index: 2;
    top: var(--s3);
    right: var(--s3);
    left: var(--s3);
    display: flex;
    justify-content: space-between;
    gap: var(--s3);
    pointer-events: none;
  }
  header > * {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 6px;
    pointer-events: auto;
  }
  .file {
    min-width: 0;
    padding-left: var(--s3);
  }
  .logo {
    flex: none;
    width: 1.625rem;
    margin-right: var(--s1);
  }
  header :global(.title) {
    min-width: 4rem;
    width: 13rem;
    font-weight: 650;
    letter-spacing: -0.01em;
  }
  .actions :global([aria-pressed='true']) {
    background: var(--pressed);
  }
  .actions :global(.error:not(:disabled) svg) {
    color: var(--error);
  }
  .actions :global(.warning:not(:disabled) svg) {
    color: var(--warning);
  }
  .actions :global(.count) {
    min-width: 1.25rem;
    padding: 0 0.3rem;
    border-radius: 1rem;
    background: var(--ink);
    font-size: var(--text-s);
    line-height: 1.25rem;
    text-align: center;
    color: #fff;
  }
  .actions :global(.spark) {
    margin: 0 var(--s1);
    border-radius: 14px;
  }

  .props {
    position: absolute;
    z-index: 1;
    top: 4.75rem;
    right: var(--s3);
    width: var(--panel-width);
    pointer-events: none;
  }
  .props :global(aside) {
    border: 0;
    border-radius: var(--radius-panel);
    background: rgb(253 253 255 / 0.9);
    box-shadow:
      var(--glass-edge),
      0 20px 50px -12px rgb(48 40 120 / 0.4);
    backdrop-filter: blur(18px);
    pointer-events: auto;
    animation: slide 0.28s cubic-bezier(0.2, 0.9, 0.3, 1.1);
  }
  @keyframes slide {
    from {
      opacity: 0;
      transform: translateX(24px);
    }
  }

  footer {
    position: absolute;
    z-index: 1;
    right: 0;
    bottom: 0;
    left: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: end;
    gap: var(--s3);
    padding: var(--s3);
    pointer-events: none;
  }
  footer .glass {
    pointer-events: auto;
  }
  /* Neben dem Dock; was höher ist, wächst nach oben und schiebt die Karte nicht weg. */
  .side {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: flex-end;
    gap: var(--s2);
    height: 0;
  }
  .side.end {
    align-items: flex-end;
  }
  .side > * {
    flex: none;
  }
  .hint {
    display: grid;
    align-content: center;
    max-width: 21rem;
    min-height: 3.6rem;
    padding: var(--s1) var(--s4);
    line-height: 1.3;
  }
  .hint small {
    display: block;
  }
  .hint small:empty,
  .hint small:not(:empty) + small {
    display: none;
  }
  .dock {
    display: flex;
    grid-column: 2;
    align-items: center;
    padding: 7px;
    border-radius: 24px;
  }
  .row {
    display: flex;
    align-items: end;
  }
  hr {
    align-self: center;
    width: 1px;
    height: 1.75rem;
    margin: 0 6px;
    border: 0;
    background: var(--line);
  }
  .item {
    position: relative;
    flex: none;
    gap: 0;
    width: calc(2.75rem + var(--near, 0) * 0.75rem);
    height: 2.75rem;
    padding: 0;
    border: 0;
    border-radius: 16px;
    background: none;
    transition:
      width 0.14s ease-out,
      transform 0.14s ease-out,
      background-color 0.18s;
  }
  .item > :global(svg) {
    transform: translateY(calc(var(--near, 0) * -0.3rem)) scale(calc(1.1 + var(--near, 0) * 0.45));
    transition: transform 0.14s ease-out;
  }
  .item:hover:not(:disabled) {
    background: none;
  }
  /* Das gewählte Werkzeug nennt seinen Namen, die übrigen erst beim Zeigen. */
  .tool[aria-pressed='true'],
  .tool[aria-pressed='true']:hover:not(:disabled) {
    gap: var(--s2);
    width: auto;
    padding: 0 var(--s4) 0 var(--s3);
    background: var(--glow);
    box-shadow: 0 8px 18px -4px rgb(110 50 210 / 0.55);
    color: #fff;
  }
  .tool[aria-pressed='true'] > :global(svg) {
    transform: none;
  }
  .name {
    display: none;
    font-weight: 650;
  }
  .tool[aria-pressed='true'] .name {
    display: inline;
  }
  .tool:not([aria-pressed='true']) .name {
    position: absolute;
    display: block;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  [data-tip]::after {
    content: attr(data-tip);
    position: absolute;
    bottom: calc(100% + 0.9rem);
    left: 50%;
    padding: 0.3rem 0.65rem;
    border-radius: 10px;
    background: var(--ink);
    font-size: var(--text-s);
    white-space: pre;
    color: #fff;
    opacity: 0;
    transform: translate(-50%, 6px) scale(0.94);
    transition:
      opacity 0.14s,
      transform 0.14s;
    pointer-events: none;
  }
  [data-tip]:is(:hover, :focus-visible)::after {
    opacity: 1;
    transform: translate(-50%, 0);
  }
  .tray {
    align-items: center;
    margin-left: 6px;
    padding-left: 6px;
    border-left: 1px solid var(--line);
    animation: unroll 0.3s cubic-bezier(0.2, 0.9, 0.3, 1.1);
  }
  @keyframes unroll {
    from {
      opacity: 0;
      transform: translateX(-18px);
    }
  }
  .terrain {
    --swatch: 1.6rem;
    width: calc(2.4rem + var(--near, 0) * 0.5rem);
  }
  .terrain[aria-pressed='true'],
  .terrain[aria-pressed='true']:hover:not(:disabled) {
    background: #fff;
    box-shadow: inset 0 0 0 2.5px var(--accent);
  }
  .sizes {
    display: flex;
    margin-left: 6px;
    padding: 3px;
    border-radius: 14px;
    background: var(--hover);
  }
  .sizes button {
    min-height: 1.875rem;
    padding: 0 0.6rem;
    border: 0;
    border-radius: 11px;
    background: none;
    font-size: var(--text-s);
  }
  .sizes button[aria-pressed='true'] {
    background: #fff;
    box-shadow: 0 1px 4px rgb(48 40 120 / 0.25);
    color: var(--accent);
  }

  .status {
    display: flex;
    align-items: center;
    min-height: 3.6rem;
    padding: 0 var(--s4);
    font-size: var(--text-s);
    color: var(--muted);
  }
  .status:not(:has(:global(label))) {
    padding: 0 var(--s2);
  }
  .status:has(:global(label)) {
    min-height: 2.25rem;
    border-radius: 14px;
  }
  .status :global(input) {
    width: 4.5rem;
  }
  .starting main {
    visibility: hidden;
  }

  .start {
    position: absolute;
    inset: 0;
    display: grid;
    align-content: safe center;
    justify-items: center;
    padding: 5.5rem var(--s4) var(--s4);
    overflow-y: auto;
  }
  .start h2 {
    margin-bottom: 2.25rem;
    font-size: clamp(1.9rem, 4.2vw, 3.4rem);
    font-weight: 600;
    line-height: 1.08;
    letter-spacing: -0.045em;
    text-align: center;
    text-wrap: balance;
  }
  .choices {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 1.25rem;
    width: min(66rem, 100%);
    perspective: 1200px;
  }
  .card {
    flex-direction: column;
    align-items: stretch;
    justify-content: flex-start;
    gap: 2px;
    padding: 12px 12px 18px;
    border: 0;
    border-radius: 28px;
    text-align: left;
    white-space: normal;
    animation: arrive 0.6s cubic-bezier(0.2, 0.9, 0.3, 1.1) backwards;
    transition:
      transform 0.3s cubic-bezier(0.2, 0.9, 0.3, 1.3),
      box-shadow 0.3s;
  }
  .card:nth-child(2) {
    animation-delay: 0.08s;
  }
  .card:nth-child(3) {
    animation-delay: 0.16s;
  }
  @keyframes arrive {
    from {
      opacity: 0;
      transform: translateY(40px) rotateX(-12deg);
    }
  }
  .card:hover:not(:disabled) {
    background: rgb(255 255 255 / 0.9);
    box-shadow:
      var(--glass-edge),
      0 34px 60px -18px rgb(80 50 190 / 0.5);
    transform: translateY(-8px);
  }
  .view {
    display: block;
    margin-bottom: var(--s3);
    overflow: hidden;
    aspect-ratio: 1.45;
    border-radius: 18px;
    background: #fff;
  }
  .view svg {
    display: block;
    width: 100%;
    height: 100%;
    font-family: 'Fira Sans', sans-serif;
    transition: transform 0.5s cubic-bezier(0.2, 0.9, 0.3, 1);
  }
  .card:hover .view svg {
    transform: scale(1.06);
  }
  .card b {
    padding: 0 var(--s2);
    font-size: 1.125rem;
    font-weight: 650;
    letter-spacing: -0.02em;
  }
  .card .note {
    padding: 0 var(--s2);
  }
  .start p {
    margin-top: 1.75rem;
    color: var(--muted);
  }
  .link {
    font-weight: 650;
    text-decoration: underline;
    text-underline-offset: 3px;
    color: var(--accent);
  }

  @media (max-width: 1360px) {
    .side {
      flex-direction: row;
      justify-content: flex-start;
      height: auto;
      min-width: 0;
    }
    .side.end {
      justify-content: flex-end;
    }
    .side > .hint {
      flex: 0 1 auto;
      min-width: 0;
    }
    footer {
      grid-template-columns: minmax(0, 1fr) auto;
    }
    .dock {
      grid-row: 2;
      grid-column: 1 / -1;
      justify-self: center;
    }
    /* Schmal, damit die zweite Zeile der Karte wenig nimmt. */
    .hint,
    .status {
      min-height: 2.25rem;
      border-radius: 14px;
    }
    .hint {
      display: flex;
      gap: var(--s3);
      align-items: center;
      max-width: 100%;
      white-space: nowrap;
    }
    .hint > span {
      overflow: hidden;
      text-overflow: ellipsis;
    }
    footer {
      gap: var(--s2) var(--s3);
    }
  }
  @media (max-width: 1180px) {
    .actions :global(.fold) {
      width: var(--control);
      padding: 0;
    }
    .actions :global(.fold .label) {
      position: absolute;
      width: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    .actions :global(.fold:has(.count)) {
      gap: 2px;
      width: auto;
      padding: 0 var(--s1);
    }
  }
  @media (max-width: 900px) {
    .dock {
      flex-direction: column;
      gap: 6px;
    }
    .tray {
      margin: 0;
      padding: 0;
      border: 0;
    }
    .start .choices {
      grid-template-columns: minmax(0, 24rem);
      justify-content: center;
    }
    .actions :global(.spark) {
      width: var(--control);
      padding: 0;
    }
    .actions :global(.spark .label) {
      position: absolute;
      width: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
  }
</style>
