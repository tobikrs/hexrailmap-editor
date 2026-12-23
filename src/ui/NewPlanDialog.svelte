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
    <label>Titel <input type="text" bind:value={title} maxlength="60" autocomplete="off" /></label>
    <div class="pair">
      <label>
        Spalten <input type="number" bind:value={cols} min={MIN_SIZE} max={MAX_COLS} required />
      </label>
      <label>
        Zeilen <input type="number" bind:value={rows} min={MIN_SIZE} max={MAX_ROWS} required />
      </label>
    </div>
    <p>
      {#if size}
        Gedruckt {mm(size.width)} × {mm(size.height)} mm bei 12 mm je Feld.
        {cols === DEFAULT_COLS && rows === DEFAULT_ROWS ? 'Das füllt genau ein A3-Blatt.' : ''}
      {:else}
        Möglich sind {MIN_SIZE} bis {MAX_COLS} Spalten und {MIN_SIZE} bis {MAX_ROWS} Zeilen.
      {/if}
    </p>
    <label>
      Grundfläche
      <select bind:value={terrain}>
        {#each ['land', 'sea'] as const as t (t)}
          <option value={t}>{TERRAIN_NAMES[t]}</option>
        {/each}
      </select>
    </label>
    <p>Der bisherige Plan lässt sich mit „Rückgängig“ zurückholen.</p>
    <footer>
      <button type="button" onclick={onclose}>Abbrechen</button>
      <button type="submit" class="primary" disabled={!size}>Plan anlegen</button>
    </footer>
  </form>
</Dialog>

<style>
  form {
    padding: 0.4rem 1.2rem 1.2rem;
  }
  label {
    display: block;
    margin-top: 0.7rem;
  }
  input,
  select {
    display: block;
    width: 100%;
    margin-top: 0.2rem;
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.8rem;
  }
  p {
    margin: 0.6rem 0;
    color: var(--muted);
  }
  footer {
    display: flex;
    justify-content: flex-end;
    gap: 0.6rem;
    margin-top: 1.2rem;
  }
</style>
