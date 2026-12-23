<script lang="ts">
  import { DEFAULT_COLS, DEFAULT_ROWS, boardSize } from '../core/hex.ts';
  import {
    createPlan,
    MAX_COLS,
    MAX_ROWS,
    MIN_SIZE,
    TERRAIN_NAMES,
    type Terrain,
  } from '../core/plan.ts';
  import Dialog from './Dialog.svelte';
  import type { Editor } from './editor.svelte.ts';
  import Icon from './Icon.svelte';

  let { editor, onclose }: { editor: Editor; onclose: () => void } = $props();

  let title = $state('');
  let cols = $state<number | null>(DEFAULT_COLS);
  let rows = $state<number | null>(DEFAULT_ROWS);
  let terrain = $state<Terrain>('land');

  const valid = (n: number | null, max: number): n is number =>
    n !== null && Number.isInteger(n) && n >= MIN_SIZE && n <= max;
  const size = $derived(
    valid(cols, MAX_COLS) && valid(rows, MAX_ROWS) ? boardSize(cols, rows) : null,
  );
  const mm = (value: number) => Math.round(value).toLocaleString('de');

  function submit(event: SubmitEvent): void {
    event.preventDefault();
    if (!valid(cols, MAX_COLS) || !valid(rows, MAX_ROWS)) return;
    editor.replace(createPlan(cols, rows, { title: title.trim(), terrain }), 'Neuer Plan');
    editor.filePlan = null;
    onclose();
  }
</script>

<Dialog title="Neuer Plan" {onclose}>
  <form onsubmit={submit}>
    <label>
      Titel
      <input type="text" bind:value={title} maxlength="60" autocomplete="off" placeholder="Plan ohne Titel" />
    </label>
    <div class="pair">
      <label>
        Spalten <input type="number" bind:value={cols} min={MIN_SIZE} max={MAX_COLS} required />
      </label>
      <label>
        Zeilen <input type="number" bind:value={rows} min={MIN_SIZE} max={MAX_ROWS} required />
      </label>
    </div>
    {#if size}
      <p class="note">
        Gedruckt {mm(size.width)} × {mm(size.height)} mm, jedes Feld 12 mm breit.
        {cols === DEFAULT_COLS && rows === DEFAULT_ROWS ? 'Das füllt genau ein A3-Blatt.' : ''}
      </p>
    {:else}
      <p class="alert error" role="alert">
        <Icon name="error" />
        <span>Möglich sind {MIN_SIZE} bis {MAX_COLS} Spalten und {MIN_SIZE} bis {MAX_ROWS} Zeilen.</span>
      </p>
    {/if}
    <label>
      Grundfläche
      <select bind:value={terrain}>
        {#each ['land', 'sea'] as const as t (t)}
          <option value={t}>{TERRAIN_NAMES[t]}</option>
        {/each}
      </select>
    </label>
    <p class="note">Der bisherige Plan bleibt unter „Datei“ > „Frühere Pläne“ erhalten.</p>
    <footer>
      <button type="button" onclick={onclose}>Abbrechen</button>
      <button type="submit" class="primary" disabled={!size}>Plan anlegen</button>
    </footer>
  </form>
</Dialog>

<style>
  form {
    display: grid;
    gap: var(--s4);
  }
  input,
  select {
    display: block;
    width: 100%;
    margin-top: var(--s1);
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--s3);
  }
  footer {
    display: flex;
    justify-content: flex-end;
    gap: var(--s2);
  }
</style>
