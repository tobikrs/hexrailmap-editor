<script lang="ts">
  import { MAX_COLS, MAX_ROWS, MIN_SIZE } from '../core/plan.ts';
  import Icon from './Icon.svelte';

  /** Spalten und Zeilen. Ungültige Zahlen bleiben stehen und nennen die Grenzen. */
  let {
    cols = $bindable(),
    rows = $bindable(),
    onchange,
  }: {
    cols: number | null;
    rows: number | null;
    /** Eine Eingabe ist abgeschlossen und beide Zahlen sind gültig. */
    onchange?: (cols: number, rows: number) => void;
  } = $props();

  const valid = (n: number | null, max: number): n is number => n !== null && Number.isInteger(n) && n >= MIN_SIZE && n <= max;
  const ok = $derived(valid(cols, MAX_COLS) && valid(rows, MAX_ROWS));

  function done(): void {
    if (valid(cols, MAX_COLS) && valid(rows, MAX_ROWS)) onchange?.(cols, rows);
  }
</script>

<div class="pair">
  <label>
    Spalten <input type="number" bind:value={cols} min={MIN_SIZE} max={MAX_COLS} required onchange={done} />
  </label>
  <label>
    Zeilen <input type="number" bind:value={rows} min={MIN_SIZE} max={MAX_ROWS} required onchange={done} />
  </label>
</div>
{#if !ok}
  <p class="alert error" role="alert">
    <Icon name="error" />
    <span>Möglich sind {MIN_SIZE} bis {MAX_COLS} Spalten und {MIN_SIZE} bis {MAX_ROWS} Zeilen.</span>
  </p>
{/if}

<style>
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--s3);
  }
  label {
    display: flex;
    align-items: center;
    gap: var(--s2);
  }
  input {
    width: 100%;
    min-width: 0;
  }
</style>
