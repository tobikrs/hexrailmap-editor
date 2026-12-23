<script lang="ts">
  import { TERRAIN_NAMES } from '../core/plan.ts';
  import { COLOR_STYLE } from '../render/style.ts';
  import type { Editor } from './editor.svelte.ts';
  import Icon from './Icon.svelte';
  import { TERRAIN_KEYS, TOOLS } from './tools.ts';

  let { editor, disabled }: { editor: Editor; disabled: boolean } = $props();

  const showsTerrain = $derived(!disabled && (editor.tool === 'brush' || editor.tool === 'fill'));
</script>

<nav aria-label="Werkzeuge">
  {#each TOOLS as tool (tool.id)}
    {#if tool.divided}<hr />{/if}
    <button
      type="button"
      class="tool"
      aria-pressed={!disabled && editor.tool === tool.id}
      aria-keyshortcuts={tool.key}
      title="{tool.title} ({tool.key})"
      {disabled}
      onclick={() => editor.setTool(tool.id)}
    >
      <Icon name={tool.id} />
      {tool.name}
    </button>
  {/each}

  {#if showsTerrain}
    <hr />
    <div role="group" aria-label="Gelände">
      {#each TERRAIN_KEYS as { terrain, key } (terrain)}
        <button
          type="button"
          class="terrain"
          aria-pressed={editor.terrain === terrain}
          aria-keyshortcuts={key}
          title="{TERRAIN_NAMES[terrain]} ({key})"
          onclick={() => (editor.terrain = terrain)}
        >
          <svg viewBox="0 0 14 16" aria-hidden="true">
            <path
              d="M7 1l6 3.500v7L7 15l-6-3.500v-7z"
              fill={COLOR_STYLE[terrain]}
              stroke={terrain === 'abroad' ? COLOR_STYLE.border : 'var(--line-strong)'}
              stroke-width={terrain === 'abroad' ? 1.8 : 1}
            />
          </svg>
          {TERRAIN_NAMES[terrain]}
        </button>
      {/each}
    </div>
  {/if}

  {#if showsTerrain && editor.tool === 'brush'}
    <div class="sizes" role="group" aria-label="Pinselbreite">
      {#each [1, 3] as const as size (size)}
        <button
          type="button"
          aria-pressed={editor.brushSize === size}
          title="{size === 1 ? '1 Feld' : '3 Felder'} breit (# wechselt)"
          onclick={() => (editor.brushSize = size)}
        >
          {size === 1 ? 'Schmal' : 'Breit'}
        </button>
      {/each}
    </div>
  {/if}
</nav>

<style>
  nav {
    padding: var(--s1);
    overflow-y: auto;
    scrollbar-width: thin;
    font-size: var(--text-s);
  }
  hr {
    margin: var(--s1) var(--s2);
    border: 0;
    border-top: 1px solid var(--line);
  }
  button {
    width: 100%;
    border-color: transparent;
    background: none;
  }
  button:focus-visible {
    outline-offset: -2px;
  }
  .tool {
    flex-direction: column;
    gap: 0;
    min-height: 2.75rem;
    padding: 0;
    line-height: 1.3;
  }
  .terrain {
    justify-content: flex-start;
    gap: 0.375rem;
    min-height: 1.625rem;
    padding: 0 0.375rem;
  }
  .terrain svg {
    flex: none;
    width: 0.875rem;
    height: 1rem;
  }
  /* Die Auswahl: Papier, feiner Rahmen, Signalrot. */
  button[aria-pressed='true'],
  button[aria-pressed='true']:hover {
    border-color: var(--accent);
    background: var(--paper);
  }
  .tool[aria-pressed='true'],
  .sizes [aria-pressed='true'] {
    color: var(--accent);
  }
  .sizes {
    display: grid;
    grid-template-columns: 6fr 5fr;
    margin-top: var(--s1);
  }
  .sizes button {
    min-height: 1.625rem;
    padding: 0;
  }
</style>
