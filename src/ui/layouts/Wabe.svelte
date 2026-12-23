<script lang="ts">
  import '@fontsource-variable/bricolage-grotesque/standard.css';
  import type { Point } from '../../core/hex.ts';
  import { TERRAIN_NAMES, type Terrain } from '../../core/plan.ts';
  import { COLOR_STYLE } from '../../render/style.ts';
  import FileMenu from '../FileMenu.svelte';
  import Icon from '../Icon.svelte';
  import Inspector from '../Inspector.svelte';
  import Act from '../parts/Act.svelte';
  import Blend from '../parts/Blend.svelte';
  import Hex from '../parts/Hex.svelte';
  import Notice from '../parts/Notice.svelte';
  import Saved from '../parts/Saved.svelte';
  import Switcher from '../parts/Switcher.svelte';
  import TitleField from '../parts/TitleField.svelte';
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
  import './wabe.css';

  let { shell, map }: LayoutProps = $props();
  const { editor, actions } = $derived(shell);

  let width = $state(0);
  let height = $state(0);
  let headHeight = $state(0);
  /** Fußzeile: eine Zeile, auf schmalen Fenstern zwei. Fest, denn ihre Breite hängt an den Steinen. */
  const footHeight = $derived(width > 1260 ? 34 : 56);

  /** Steine schrumpfen auf niedrigen Fenstern, damit die Spalten ohne Rollen passen. */
  const hex = $derived(Math.round(Math.max(44, Math.min(64, (height - headHeight - 24) / (TOOLS.length + 1) / 0.94))));
  /** Unter dieser Größe passt der Name nicht mehr auf den Stein. */
  const named = $derived(hex >= 54);
  const side = $derived(hex * 1.5 + 10);
  const inset = $derived({ top: headHeight - 6, right: side, bottom: footHeight - 8, left: side });

  // Eigenschaften stehen direkt neben der Auswahl, eine offene Liste rechts am Rand.
  const PANEL = 272;
  const GAP = 18;
  let panelHeight = $state(0);
  const bubble = $derived.by(() => {
    const { anchor } = shell;
    if (!anchor || editor.panel) return null;
    const after = anchor.x + anchor.reach + GAP;
    const flip = after + PANEL > width - 8;
    const left = flip ? anchor.x - anchor.reach - GAP - PANEL : after;
    const top = Math.max(headHeight, Math.min(height - panelHeight - 16, anchor.y - 56));
    return {
      left: Math.max(8, Math.min(width - PANEL - 8, left)),
      top,
      tip: Math.max(20, Math.min(panelHeight - 24, anchor.y - top)),
      flip,
    };
  });

  // Wabe am Zeiger: innen Gelände, außen Werkzeuge.
  let comb = $state.raw<Point | null>(null);
  let combBox = $state<HTMLElement>();
  const RING = 60;
  /** Plätze auf den Ringen um den Zeiger, im Uhrzeigersinn ab oben rechts. */
  function places(ring: number): Point[] {
    const corners = [30, 90, 150, 210, 270, 330].map((degrees) => {
      const angle = ((degrees - 90) * Math.PI) / 180;
      return { x: Math.cos(angle) * ring, y: Math.sin(angle) * ring };
    });
    return corners.flatMap((from, i) => {
      const to = corners[(i + 1) % 6]!;
      return Array.from({ length: ring }, (_, step) => ({
        x: from.x + ((to.x - from.x) * step) / ring,
        y: from.y + ((to.y - from.y) * step) / ring,
      }));
    });
  }
  const inner = places(1);
  const outer = [...places(2), ...places(3)];

  function openComb(at: Point): void {
    const reach = 2.7 * RING;
    comb = {
      x: Math.max(reach, Math.min(width - reach, at.x)),
      y: Math.max(reach, Math.min(height - reach, at.y)),
    };
    queueMicrotask(() => combBox?.focus());
  }
  const put = ({ x, y }: Point) => `translate(-50%, -50%) translate(${x * RING}px, ${y * RING}px)`;

  const start = {
    blank: () => shell.startBlank(),
    generate: () => shell.generate(),
    example: () => shell.showExamples(),
  };
  /** Gewählter Stein. */
  const LIT = { top: 'var(--accent)', side: 'var(--accent-dark)', class: 'lit' };
  const SIDES: Partial<Record<Terrain, string>> = { hill: '#92521a', sea: '#25699f', lake: '#4f93bf' };
  const painting = $derived(TERRAIN_TOOLS.includes(editor.tool));
  const rimOf = (terrain: Terrain): string | undefined => {
    if (painting && editor.terrain === terrain) return 'var(--ink)';
    return terrain === 'abroad' ? COLOR_STYLE.border : undefined;
  };
</script>

<svelte:window
  bind:innerWidth={width}
  bind:innerHeight={height}
  onpointerdown={(e) => {
    if (comb && !combBox?.contains(e.target as Node)) comb = null;
  }}
  onclick={() => (comb = null)}
  onkeydown={(e) => e.key === 'Escape' && (comb = null)}
  oncontextmenu={(e) => {
    // Windows meldet den Rechtsklick erst beim Loslassen, dann liegt schon ein Stein darunter.
    if (comb) e.preventDefault();
  }}
/>

{#snippet tool(entry: (typeof TOOLS)[number])}
  <Hex {...toolProps(shell, entry)} {...editor.tool === entry.id ? LIT : {}}>
    <Icon name={entry.id} /><span class={{ unseen: !named }}>{entry.name}</span>
  </Hex>
{/snippet}

{#snippet terrain(entry: (typeof TERRAIN_KEYS)[number])}
  <Hex
    {...terrainProps(shell, entry)}
    top={COLOR_STYLE[entry.terrain]}
    side={SIDES[entry.terrain]}
    rim={rimOf(entry.terrain)}
    class="ground"
  >
    <span class={{ unseen: !named }}>{TERRAIN_NAMES[entry.terrain]}</span>
  </Hex>
{/snippet}

<div
  class={{ wabe: true, starting: shell.starting, seen: editor.plan.geo && editor.mapOpacity > 0 }}
  style:--hex="{hex}px"
  style:--side-width="{side}px"
>
  <main>{@render map({ inset, onmenu: openComb })}</main>

  <header bind:clientHeight={headHeight}>
    <div class="name">
      <h1 class="unseen">Dampfross Map-Editor</h1>
      <TitleField {shell} />
      {#if !shell.starting}<small><Saved {shell} /></small>{/if}
    </div>
    <div class="tools">
      <FileMenu entries={shell.fileEntries} />
      <Act action={actions.undo} class="icon" />
      <Act action={actions.redo} class="icon" />
    </div>
    <div class="tools end">
      <Act action={actions.places} class="fold" />
      <Act action={actions.check} class="fold {actions.check.icon}" />
      <Act action={actions.save} class="fold" />
      <Act action={actions.generate} class="fold" />
      <Act action={actions.print} class="primary fold" />
      <Act action={actions.help} class="icon" />
      <Switcher {shell} class="icon" />
    </div>
  </header>

  {#if shell.starting}
    <section class="start" aria-labelledby="start">
      <h2 id="start">Leg den ersten Stein</h2>
      <div class="choices">
        {#each startChoices() as { id, title, text, drawing } (id)}
          <button type="button" class="hex big" onclick={start[id]}>
            <svg viewBox="0 0 200 238" aria-hidden="true">
              <defs><clipPath id="stein-{id}"><path d="M100 14l82 47.300v94.600L100 203 18 155.900V61.300z" /></clipPath></defs>
              <path class="base" d="M100 26l82 47.300v94.600L100 215 18 167.900V73.300z" />
              <g class="face">
                <path d="M100 14l82 47.300v94.600L100 203 18 155.900V61.300z" />
                <g clip-path="url(#stein-{id})">
                  <svg x="-6" y="4" width="212" height="135" viewBox="0 0 {SKETCH.width} {SKETCH.height}">{@html drawing}</svg>
                  <path class="plate" d="M0 128h200v90H0z" />
                </g>
              </g>
            </svg>
            <span class="caption"><b>{title}</b><span>{text}</span></span>
          </button>
        {/each}
      </div>
      <p>Oder eine Plandatei hierher ziehen. <button type="button" onclick={() => shell.openFile()}>Datei öffnen</button></p>
    </section>
  {:else}
    <nav class="column" aria-label="Werkzeuge">
      {#each TOOLS as entry (entry.id)}{@render tool(entry)}{/each}
    </nav>
    <div class="column right">
      <div role="group" aria-label="Gelände">
        {#each TERRAIN_KEYS as entry (entry.terrain)}{@render terrain(entry)}{/each}
      </div>
      <div class="sizes" role="group" aria-label="Pinselbreite">
        {#each BRUSH_SIZES as entry (entry.size)}
          <button {...sizeProps(shell, entry)} class="dot">
            <svg viewBox="0 0 28 28" aria-hidden="true">
              {#each entry.size === 1 ? [[14, 14]] : [[9.500, 10.500], [18.500, 10.500], [14, 18.300]] as [x, y] (x)}
                <path d="M{x} {y! - 4.600}l4 2.300v4.600l-4 2.300-4-2.300v-4.600z" />
              {/each}
            </svg>
            <span class="unseen">{entry.name}</span>
          </button>
        {/each}
      </div>
      <div class="zoom" role="group" aria-label="Zoom">
        <button type="button" class="dot" aria-label="Vergrößern" title="Vergrößern (+)" onclick={() => shell.zoomBy(1.25)}><Icon name="plus" /></button>
        <button type="button" class="dot tabular" aria-label="Ganzen Plan zeigen" title="Ganzen Plan zeigen (0). 100 % entspricht der gedruckten Größe" onclick={() => shell.fit()}>{Math.round(shell.zoom * 100)}%</button>
        <button type="button" class="dot" aria-label="Verkleinern" title="Verkleinern (−)" onclick={() => shell.zoomBy(0.8)}><Icon name="minus" /></button>
      </div>
    </div>
  {/if}
  <footer style:height="{footHeight}px">
    <span class="hint" data-testid="schritt">{shell.hint}</span>
    {#if !shell.starting}
      <span class="tabular" data-testid="feld">{shell.hoverText}</span>
      <Blend {shell} />
    {/if}
  </footer>

  <div
    class={{ props: true, bubble: !!bubble, flip: bubble?.flip }}
    style:left={bubble && `${bubble.left}px`}
    style:top={bubble && `${bubble.top}px`}
    style:--tip="{bubble?.tip ?? 0}px"
    bind:clientHeight={panelHeight}
  >
    <Inspector {editor} findings={shell.findings} />
  </div>

  {#if comb}
    <div
      bind:this={combBox}
      class="comb"
      role="group"
      tabindex="-1"
      aria-label="Werkzeuge am Zeiger"
      style:left="{comb.x}px"
      style:top="{comb.y}px"
    >
      {#each TERRAIN_KEYS as entry, i (entry.terrain)}
        <span class="slot" style:transform={put(inner[i]!)} style:--i={i}>{@render terrain(entry)}</span>
      {/each}
      <span class="slot" style:transform={put(inner[5]!)} style:--i={5}>
        <Hex
          title="Pinselbreite wechseln (#)"
          onclick={() => {
            editor.brushSize = editor.brushSize === 1 ? 3 : 1;
            editor.setTool('brush');
          }}><span>{editor.brushSize === 1 ? 'Breiter' : 'Schmaler'}</span></Hex
        >
      </span>
      {#each TOOLS as entry, i (entry.id)}
        <span class="slot" style:transform={put(outer[i]!)} style:--i={i + 6}>{@render tool(entry)}</span>
      {/each}
      {#each [actions.undo, actions.redo] as action, i (action.name)}
        <span class="slot" style:transform={put(outer[TOOLS.length + i]!)} style:--i={TOOLS.length + i + 6}>
          <Hex title={action.title} aria-label={action.name} disabled={action.disabled} onclick={action.run}><Icon name={action.icon} /></Hex>
        </span>
      {/each}
    </div>
  {/if}
  <Notice {shell} />
</div>

<style>
  .wabe {
    position: relative;
    height: 100vh;
    overflow: hidden;
    /* Zartes Wabenmuster auf dem Tisch. */
    background: var(--desk)
      url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='48.500' height='84'%3E%3Cpath d='M24.250 0v14L48.500 28v28L24.250 70v14M24.250 14L0 28v28l24.250 14' fill='none' stroke='%23fff' stroke-opacity='.55' stroke-width='1.5'/%3E%3C/svg%3E");
  }
  main {
    position: absolute;
    inset: 0;
  }
  .starting main {
    visibility: hidden;
  }

  header {
    position: absolute;
    z-index: 2;
    top: 0;
    right: 0;
    left: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s4);
    padding: var(--s3) var(--s4) var(--s4);
    pointer-events: none;
  }
  header > * {
    pointer-events: auto;
  }
  .name {
    flex: 0 1 19rem;
    min-width: 8rem;
    line-height: 1.1;
  }
  .name :global(.title) {
    width: 100%;
    height: 2rem;
    margin-left: -0.5rem;
    font-size: 1.625rem;
    font-weight: 800;
    letter-spacing: -0.03em;
  }
  .name small {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tools {
    display: flex;
    gap: 6px;
  }
  .tools :global(.menu > button) {
    padding: 0 var(--s2) 0 var(--s3);
    border: 0;
    background: #fff;
    box-shadow: 0 var(--thick) 0 var(--side);
  }
  .tools :global([aria-pressed='true']) {
    background: var(--accent);
    color: #fff;
  }
  .tools :global(.error:not(:disabled, [aria-pressed='true']) svg) {
    color: var(--error);
  }
  .tools :global(.warning:not(:disabled, [aria-pressed='true']) svg) {
    color: var(--warning);
  }
  .tools :global(.count) {
    padding: 0 0.4rem;
    border-radius: 1rem;
    background: var(--ink);
    font-size: var(--text-s);
    color: #fff;
  }
  /* Zickzack wie auf dem Plan: Jeder zweite Stein rückt um einen halben ein. */
  .column {
    position: absolute;
    z-index: 1;
    top: 5rem;
    left: 8px;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    width: calc(var(--hex) * 1.5);
    pointer-events: none;
  }
  .column.right {
    right: 8px;
    left: auto;
  }
  .column :global(.hex) {
    display: flex;
    margin-bottom: calc(var(--hex) * -0.375);
  }
  .column :global(.hex:nth-child(even)) {
    margin-left: calc(var(--hex) * 0.49);
  }
  .wabe :global(.hex.lit) {
    color: #fff;
  }
  /* Auf den Geländefarben muss die Schrift dunkler sein als sonst. */
  .wabe :global(.hex.ground) {
    color: #031a14;
  }
  .column :global(.hex) {
    animation: land 0.5s cubic-bezier(0.3, 1.5, 0.5, 1) backwards;
  }
  .column :global(.hex:nth-child(3n + 2)) {
    animation-delay: 0.06s;
  }
  .column :global(.hex:nth-child(3n)) {
    animation-delay: 0.12s;
  }
  @keyframes land {
    from {
      opacity: 0;
      transform: translateY(-30px) scale(1.2);
    }
  }
  .sizes,
  .zoom {
    display: flex;
    gap: 6px;
    align-self: center;
    margin-top: calc(var(--hex) * 0.6);
    pointer-events: auto;
  }
  .zoom {
    flex-direction: column;
    margin-top: var(--s5);
  }
  .dot {
    width: 2.5rem;
    height: 2.25rem;
    padding: 0;
    font-size: var(--text-s);
  }
  .dot svg {
    width: 1.75rem;
    fill: currentColor;
  }
  .dot[aria-pressed='true'],
  .dot[aria-pressed='true']:hover {
    background: var(--accent);
    color: #fff;
  }
  footer {
    position: absolute;
    right: var(--side-width);
    bottom: 0;
    left: var(--side-width);
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0 var(--s5);
    padding: 0 var(--s4) 5px;
    font-size: var(--text-s);
    color: var(--muted);
  }
  .hint {
    font-size: var(--text-m);
    font-weight: 650;
    color: var(--ink);
  }
  /* Scheint die echte Karte durch, reicht sie bis unter die Schrift; dann braucht die einen Grund. */
  .seen .name,
  .seen footer {
    background: rgb(246 252 249 / 0.92);
  }
  .seen .name {
    padding: 2px var(--s2) 4px;
    border-radius: var(--radius);
  }
  .seen footer {
    border-radius: 16px 16px 0 0;
  }

  .props {
    position: absolute;
    z-index: 2;
    top: 5rem;
    right: calc(var(--side-width) + 4px);
    width: var(--panel-width);
    max-height: calc(100% - 7.75rem);
    pointer-events: none;
  }
  .props :global(aside) {
    position: relative;
    max-height: calc(100vh - 7.75rem);
    border: 0;
    border-radius: var(--radius-panel);
    background: #fff;
    box-shadow:
      0 7px 0 #a3d3bf,
      0 26px 44px -10px rgb(8 60 46 / 0.45);
    pointer-events: auto;
  }
  .bubble {
    right: auto;
    animation: pop 0.26s cubic-bezier(0.3, 1.6, 0.5, 1);
  }
  .bubble:has(:global(aside:not([hidden])))::before {
    content: '';
    position: absolute;
    z-index: 1;
    top: var(--tip);
    left: -7px;
    width: 18px;
    height: 18px;
    border-radius: 4px;
    background: #fff;
    transform: translateY(-50%) rotate(45deg);
  }
  .bubble.flip:has(:global(aside:not([hidden])))::before {
    right: -7px;
    left: auto;
  }
  @keyframes pop {
    from {
      opacity: 0;
      transform: scale(0.85);
    }
  }

  .comb {
    --hex: 66px;
    position: absolute;
    z-index: 5;
    width: 0;
    height: 0;
    outline: none;
  }
  .comb::before {
    content: '';
    position: absolute;
    top: 0;
    left: 0;
    width: 350px;
    aspect-ratio: 1;
    border-radius: 50%;
    background: radial-gradient(rgb(8 60 46 / 0.28), transparent 70%);
    transform: translate(-50%, -50%);
    pointer-events: none;
  }
  .slot {
    position: absolute;
    top: 0;
    left: 0;
  }
  .slot :global(.hex) {
    display: flex;
    animation: bloom 0.3s cubic-bezier(0.3, 1.7, 0.5, 1) backwards;
    animation-delay: calc(var(--i) * 9ms);
  }
  @keyframes bloom {
    from {
      opacity: 0;
      transform: scale(0.3);
    }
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
    font-size: clamp(2.2rem, 5.4vw, 4.4rem);
    font-weight: 800;
    font-stretch: 85%;
    line-height: 1;
    letter-spacing: -0.045em;
    text-align: center;
  }
  .choices {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    margin: var(--s4) 0;
  }
  .big {
    position: relative;
    width: min(21.5rem, 31vw, 58vh);
    min-width: 15rem;
    margin: 0 -0.4rem;
    padding: 0;
    border: 0;
    background: none;
    white-space: normal;
    animation: land 0.6s cubic-bezier(0.3, 1.5, 0.5, 1) backwards;
  }
  .big:hover:not(:disabled) {
    background: none;
  }
  .big:nth-child(2) {
    animation-delay: 0.09s;
  }
  .big:nth-child(3) {
    animation-delay: 0.18s;
  }
  .big > svg {
    display: block;
    width: 100%;
    overflow: visible;
    font-family: 'Fira Sans', sans-serif;
  }
  .big .base {
    fill: var(--side);
    stroke: var(--side);
    stroke-width: 14;
    stroke-linejoin: round;
  }
  .big .face > path {
    fill: #fff;
    stroke: #fff;
    stroke-width: 14;
    stroke-linejoin: round;
  }
  .big .plate {
    fill: #fff;
  }
  .big .face,
  .caption {
    transition: transform 0.2s cubic-bezier(0.3, 1.8, 0.5, 1);
  }
  .big:hover :is(.face, .caption) {
    transform: translateY(-6px);
  }
  .big:active :is(.face, .caption) {
    transform: translateY(8px);
  }
  .big:focus-visible {
    outline: none;
  }
  .big:focus-visible .face > path {
    stroke: var(--accent);
  }
  .caption {
    position: absolute;
    top: 56.5%;
    right: 16%;
    left: 16%;
    display: grid;
    gap: 2px;
    font-size: 0.8125rem;
    line-height: 1.2;
    text-align: center;
    text-wrap: balance;
    color: var(--muted);
  }
  .caption b {
    font-size: 1.125rem;
    letter-spacing: -0.02em;
    color: var(--ink);
  }

  @media (max-width: 1260px) {
    footer {
      flex-wrap: wrap;
      align-content: center;
    }
    .tools :global(.fold) {
      width: var(--control);
      padding: 0;
    }
    .tools :global(.fold .label) {
      position: absolute;
      width: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    .tools :global(.fold:has(.count)) {
      gap: 3px;
      width: auto;
      padding: 0 6px;
    }
  }
  @media (max-width: 940px) {
    header {
      gap: var(--s2);
      padding-inline: var(--s2);
    }
    .name {
      min-width: 6rem;
    }
    .name :global(.title) {
      margin-left: 0;
      font-size: 1.125rem;
    }
  }
</style>
