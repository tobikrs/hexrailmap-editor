<script lang="ts">
  import { TERRAIN_NAMES } from '../core/plan.ts';
  import { COLOR_STYLE } from '../render/style.ts';
  import type { Editor } from './editor.svelte.ts';
  import Icon from './Icon.svelte';
  import { TERRAIN_KEYS, TOOLS } from './tools.ts';

  let { editor }: { editor: Editor } = $props();

  const showsTerrain = $derived(editor.tool === 'brush' || editor.tool === 'fill');
</script>

<nav aria-label="Werkzeuge">
  <div class="tools">
    {#each TOOLS as tool (tool.id)}
      <button
        type="button"
        aria-pressed={editor.tool === tool.id}
        title={tool.hint}
        onclick={() => editor.setTool(tool.id)}
      >
        <Icon name={tool.id} />
        <span>{tool.name}</span>
        <kbd>{tool.key}</kbd>
      </button>
    {/each}
  </div>

  {#if showsTerrain}
    <h2>Gelände</h2>
    <div class="tools">
      {#each TERRAIN_KEYS as { terrain, key } (terrain)}
        <button
          type="button"
          aria-pressed={editor.terrain === terrain}
          onclick={() => (editor.terrain = terrain)}
        >
          <i
            style:background={COLOR_STYLE[terrain]}
            style:border={terrain === 'abroad' ? `2px solid ${COLOR_STYLE.border}` : null}
          ></i>
          <span>{TERRAIN_NAMES[terrain]}</span>
          <kbd>{key}</kbd>
        </button>
      {/each}
    </div>
  {/if}

  {#if editor.tool === 'brush'}
    <h2>Pinselbreite</h2>
    <div class="sizes">
      {#each [1, 3] as const as size (size)}
        <button
          type="button"
          aria-pressed={editor.brushSize === size}
          title={size === 1 ? '1 Feld breit' : '3 Felder breit'}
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
    padding: 0.6rem 0.5rem;
    overflow-y: auto;
  }
  h2 {
    margin: 1rem 0.5rem 0.35rem;
    font-size: 0.8rem;
    font-weight: 500;
    color: var(--muted);
  }
  .tools {
    display: grid;
    gap: 1px;
  }
  .tools button {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    width: 100%;
    padding: 0.4rem 0.5rem;
    border: 0;
    background: none;
    text-align: left;
  }
  .tools button:hover {
    background: var(--hover);
  }
  .tools span {
    flex: 1;
  }
  .tools button[aria-pressed='true'],
  .sizes button[aria-pressed='true'] {
    background: var(--accent);
    color: #fff;
  }
  .tools button[aria-pressed='true'] kbd {
    color: #d5e3dc;
  }
  kbd {
    font: inherit;
    font-size: 0.8rem;
    color: var(--muted);
  }
  i {
    width: 1.25rem;
    height: 1.25rem;
    border: 1px solid rgb(0 0 0 / 0.35);
    border-radius: 50%;
  }
  .sizes {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.3rem;
    margin: 0 0.5rem;
  }
</style>
